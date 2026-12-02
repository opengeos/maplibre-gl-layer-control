import type {
  IControl,
  Map as MapLibreMap,
  MapEventType,
  LayerSpecification,
  AllPaintProperties,
} from "maplibre-gl";
import type {
  LayerControlOptions,
  LayerState,
  LayerStates,
  PartialLayerStates,
  OriginalStyle,
  InternalControlState,
  CustomLayerAdapter,
  LayerGroupState,
  BackgroundLayerVisibility,
  BackgroundPresets,
} from "./types";
import { CustomLayerRegistry } from "./CustomLayerRegistry";
import { resolveLabels } from "./labels";
import type { LayerControlLabels } from "./labels";
import {
  getLayerType,
  getLayerOpacity,
  getOpacityProperty,
  setLayerOpacity,
} from "../utils/layerUtils";
import {
  cacheOriginalLayerStyle,
  restoreOriginalStyle,
} from "../utils/styleCache";
import { normalizeColor } from "../utils/colorUtils";
import { formatNumericValue, clamp } from "../utils/formatters";
import {
  STYLE_PROPERTY_SPECS,
  STYLE_PROPERTY_SPEC_BY_PROPERTY,
  isUnsetValue,
  type EditableLayerType,
  type StylePropertySpec,
} from "../utils/styleProperties";
import {
  getLayerColor,
  getLayerColorCategories,
  getLayerColorFromSpec,
  getLayerSymbolStyle,
  createLayerSymbolSVG,
  createBackgroundGroupSymbolSVG,
  createCategorizedSymbolSVG,
  listPatternImages,
  type FillPatternImage,
} from "../utils/symbolUtils";

/**
 * LayerControl - A comprehensive layer control for MapLibre GL
 * Provides visibility toggle, opacity control, and advanced style editing
 */
export class LayerControl implements IControl {
  private map!: MapLibreMap;
  private mapContainer!: HTMLElement;
  private container!: HTMLDivElement;
  private button!: HTMLButtonElement;
  private panel!: HTMLDivElement;

  // Panel positioning
  private resizeHandler: (() => void) | null = null;
  private mapResizeHandler: (() => void) | null = null;
  // Map listeners added by setupLayerChangeListeners, kept so onRemove can take them off again.
  private mapLayerListeners: Array<
    [keyof MapEventType, (e: MapEventType[keyof MapEventType]) => void]
  > = [];

  // State management
  private state: InternalControlState;
  private targetLayers: string[];
  private styleEditors: Map<string, HTMLElement>;
  private initialSourceIds: Set<string> | null = null;
  private initialLayerIds: Set<string> | null = null;
  private initialLayerStates: PartialLayerStates;

  // Panel width management
  private minPanelWidth: number;
  private maxPanelWidth: number;
  private initialPanelWidth: number;
  /** Explicit max panel height; null means fill available vertical space */
  private maxPanelHeight: number | null;
  private showStyleEditor: boolean;
  private showAllStyleProperties: boolean;
  private showOpacitySlider: boolean;
  private showLayerSymbol: boolean;
  private excludeDrawnLayers: boolean;
  private excludeLayerPatterns: RegExp[];
  private customLayerRegistry: CustomLayerRegistry | null = null;
  private customLayerUnsubscribe: (() => void) | null = null;
  private removedCustomLayerIds: Set<string> = new Set();
  private nativeLayerGroups: Map<string, string[]> = new Map();
  /** Layer groups from the custom layer adapters, as of the last panel build */
  private groupStates: Map<string, LayerGroupState> = new Map();
  /** Group IDs, parents, and memberships the panel was last built from */
  private groupStructureKey = "";
  private basemapStyleUrl: string | null = null;
  private basemapLayerIds: Set<string> | null = null;
  /** True when `basemapLayerIds` came from the option, which is authoritative even when empty. */
  private basemapLayerIdsProvided = false;
  /** Set once onAdd has listed the map's layers (after any basemapStyleUrl fetch). */
  private layersListed = false;
  /** setLayerState calls made before the layers were listed, applied once they are. */
  private pendingLayerStates = new Map<
    string,
    Partial<Pick<LayerState, "visible" | "opacity" | "name">>
  >();
  /** Panel order set through setLayerOrder, used to order layers with nothing on the map. */
  private layerOrderHint: string[] | null = null;
  private widthFrame: number | null = null;

  // Exact-opacity input popup
  private opacityInputEl: HTMLDivElement | null = null;

  // Panel edge-drag resizing (handles on both the left and right edges)
  private resizeHandleEls: HTMLDivElement[] = [];
  /** Which edge is anchored to the control corner (the other edge is "free") */
  private panelAnchorSide: "left" | "right" = "right";
  private isPanelResizing = false;
  /** The physical edge being dragged in the current resize gesture */
  private panelResizeEdge: "left" | "right" = "left";
  private panelResizeStartX: number | null = null;
  private panelResizeStartWidth: number | null = null;
  private panelResizeStartOffset = 0;

  // Context menu and drag-drop
  private contextMenuEl: HTMLDivElement | null = null;
  private enableContextMenu: boolean;
  private enableDragAndDrop: boolean;
  private onLayerRename?: (
    layerId: string,
    oldName: string,
    newName: string,
  ) => void;
  private onLayerReorder?: (layerOrder: string[]) => void;
  private onLayerRemove?: (layerId: string) => void;
  private onLayerStyleChange?: (
    layerId: string,
    property: string,
    value: unknown,
  ) => void;
  private onBackgroundVisibilityChange?: (visible: boolean) => void;
  private onBackgroundOpacityChange?: (opacity: number) => void;

  // Background-layer visibility presets
  private enableBackgroundPresets: boolean;
  private backgroundPresetStorageKey: string;
  private onBackgroundPresetsChange?: (presets: BackgroundPresets) => void;

  // User-facing strings (English defaults merged with options.labels)
  private labels: LayerControlLabels;

  constructor(options: LayerControlOptions = {}) {
    this.labels = resolveLabels(options.labels);
    this.minPanelWidth = options.panelMinWidth || 240;
    this.maxPanelWidth = options.panelMaxWidth || 960;
    this.initialPanelWidth = options.panelWidth || 350;
    // When no explicit max height is given, the panel grows to fill the
    // available vertical space in the map container (computed in
    // updatePanelPosition) instead of being capped at a fixed height.
    this.maxPanelHeight = options.panelMaxHeight ?? null;
    this.showStyleEditor = options.showStyleEditor !== false;
    this.showAllStyleProperties = options.showAllStyleProperties === true;
    this.showOpacitySlider = options.showOpacitySlider !== false;
    this.showLayerSymbol = options.showLayerSymbol !== false;
    this.excludeDrawnLayers = options.excludeDrawnLayers !== false;
    this.excludeLayerPatterns = this.wildcardPatternsToRegex(
      options.excludeLayers || [],
    );

    // Context menu and drag-drop options
    this.enableContextMenu = options.enableContextMenu !== false;
    this.enableDragAndDrop = options.enableDragAndDrop !== false;
    this.onLayerRename = options.onLayerRename;
    this.onLayerReorder = options.onLayerReorder;
    this.onLayerRemove = options.onLayerRemove;
    this.onLayerStyleChange = options.onLayerStyleChange;
    this.onBackgroundVisibilityChange = options.onBackgroundVisibilityChange;
    this.onBackgroundOpacityChange = options.onBackgroundOpacityChange;

    // Background-layer visibility presets
    this.enableBackgroundPresets = options.enableBackgroundPresets !== false;
    this.backgroundPresetStorageKey =
      options.backgroundPresetStorageKey ||
      "maplibre-layer-control:background-presets";
    this.onBackgroundPresetsChange = options.onBackgroundPresetsChange;

    this.initialLayerStates = options.layerStates || {};

    this.state = {
      collapsed: options.collapsed !== false,
      panelWidth: options.panelWidth || 350,
      activeStyleEditor: null,
      layerStates: {},
      originalStyles: new Map<string, OriginalStyle>(),
      userInteractingWithSlider: false,
      backgroundLegendOpen: false,
      expandedCategoryLayers: new Set<string>(),
      backgroundLayerVisibility: new Map<string, boolean>(),
      onlyRenderedFilter: false,
      contextMenu: {
        visible: false,
        targetLayerId: null,
        x: 0,
        y: 0,
      },
      renamingLayerId: null,
      customLayerNames: new Map<string, string>(),
      drag: {
        active: false,
        layerId: null,
        startY: 0,
        currentY: 0,
        placeholder: null,
        draggedElement: null,
      },
      isStyleOperationInProgress: false,
    };

    this.targetLayers = options.layers || Object.keys(this.initialLayerStates);
    this.styleEditors = new Map<string, HTMLElement>();

    // Initialize custom layer registry if adapters are provided
    if (options.customLayerAdapters && options.customLayerAdapters.length > 0) {
      this.customLayerRegistry = new CustomLayerRegistry();
      options.customLayerAdapters.forEach((adapter) => {
        this.customLayerRegistry!.register(adapter);
      });
    }

    // Store basemap style URL for reliable layer detection
    this.basemapStyleUrl = options.basemapStyleUrl || null;
    if (options.basemapLayerIds) {
      this.basemapLayerIds = new Set(options.basemapLayerIds);
      this.basemapLayerIdsProvided = true;
    }
  }

  /**
   * Whether basemap membership is decided by a known list of basemap layer IDs
   * (the `basemapLayerIds` option, or the layers of `basemapStyleUrl`) rather
   * than by heuristics. A fetched style only counts when it had layers; an
   * explicit list counts even when empty.
   */
  private hasBasemapLayerIds(): boolean {
    return (
      this.basemapLayerIds !== null &&
      (this.basemapLayerIdsProvided || this.basemapLayerIds.size > 0)
    );
  }

  /**
   * Called when the control is added to the map
   */
  onAdd(map: MapLibreMap): HTMLElement {
    this.map = map;
    this.mapContainer = map.getContainer();
    this.layersListed = false;
    this.pendingLayerStates.clear();

    // Capture initial source IDs and layer IDs (basemap) before auto-detecting layers
    // Sources and layers added after this point are considered user-added
    const style = this.map.getStyle();
    if (style && style.sources) {
      this.initialSourceIds = new Set(Object.keys(style.sources));
    } else {
      this.initialSourceIds = new Set();
    }

    // Capture initial layer IDs - any layer added after this is user-added
    if (style && style.layers) {
      this.initialLayerIds = new Set(style.layers.map((layer) => layer.id));
    } else {
      this.initialLayerIds = new Set();
    }

    this.container = this.createContainer();
    this.button = this.createToggleButton();
    this.panel = this.createPanel();

    this.container.appendChild(this.button);
    // Append panel to map container for independent positioning (avoids overlap with other controls)
    this.mapContainer.appendChild(this.panel);

    // Create context menu element (appended to map container)
    if (this.enableContextMenu) {
      this.contextMenuEl = this.createContextMenu();
      this.mapContainer.appendChild(this.contextMenuEl);
    }

    // Setup event listeners
    this.setupEventListeners();

    // If basemapStyleUrl is provided, fetch it first for reliable layer detection
    if (this.basemapStyleUrl && !this.basemapLayerIds) {
      this.fetchBasemapStyle()
        .then(() => {
          // Auto-detect layers after basemap style is fetched
          if (Object.keys(this.state.layerStates).length === 0) {
            this.autoDetectLayers();
          }
          // Build layer items
          this.buildLayerItems();
          this.finishListing();
        })
        .catch((error) => {
          console.warn(
            "Failed to fetch basemap style, falling back to heuristic detection:",
            error,
          );
          // Fall back to heuristic detection
          if (Object.keys(this.state.layerStates).length === 0) {
            this.autoDetectLayers();
          }
          this.buildLayerItems();
          this.finishListing();
        });
    } else {
      // Auto-detect layers using source-based heuristics
      if (Object.keys(this.state.layerStates).length === 0) {
        this.autoDetectLayers();
      }
      // Build layer items
      this.buildLayerItems();
      this.finishListing();
    }

    // If panel starts expanded, update position after control is added to DOM
    if (!this.state.collapsed) {
      // Use requestAnimationFrame to wait until container is in DOM and positioned
      requestAnimationFrame(() => {
        this.updatePanelPosition();
      });
    }

    return this.container;
  }

  /**
   * Fetch the basemap style JSON and extract layer IDs.
   * This provides reliable distinction between basemap and user-added layers.
   */
  private async fetchBasemapStyle(): Promise<void> {
    if (!this.basemapStyleUrl) return;

    try {
      const response = await fetch(this.basemapStyleUrl);
      if (!response.ok) {
        throw new Error(`HTTP error! status: ${response.status}`);
      }
      const styleJson = await response.json();

      // Extract layer IDs from the basemap style
      if (styleJson && Array.isArray(styleJson.layers)) {
        this.basemapLayerIds = new Set(
          styleJson.layers.map((layer: { id: string }) => layer.id),
        );
      } else {
        this.basemapLayerIds = new Set();
      }
    } catch (error) {
      console.warn(
        "Failed to fetch basemap style from URL:",
        this.basemapStyleUrl,
        error,
      );
      throw error;
    }
  }

  /**
   * Called when the control is removed from the map
   */
  onRemove(): void {
    // Clean up custom layer registry subscription
    if (this.customLayerUnsubscribe) {
      this.customLayerUnsubscribe();
      this.customLayerUnsubscribe = null;
    }
    if (this.customLayerRegistry) {
      this.customLayerRegistry.destroy();
      this.customLayerRegistry = null;
    }

    // Remove resize event listeners
    if (this.resizeHandler) {
      window.removeEventListener("resize", this.resizeHandler);
      this.resizeHandler = null;
    }
    if (this.mapResizeHandler) {
      this.map.off("resize", this.mapResizeHandler);
      this.mapResizeHandler = null;
    }

    // Remove map layer-change listeners. Left behind, they kept syncing a removed control on
    // every map event, and a host that rebuilds the control piled up one more set each time.
    for (const [type, fn] of this.mapLayerListeners) {
      this.map.off(type, fn);
    }
    this.mapLayerListeners = [];

    // Clean up context menu
    if (this.contextMenuEl) {
      this.contextMenuEl.parentNode?.removeChild(this.contextMenuEl);
      this.contextMenuEl = null;
    }

    // Clean up the exact-opacity input popup
    this.hideOpacityInput();

    // Clean up any active drag state
    this.cleanupDragState();

    // Remove panel from map container
    this.panel.parentNode?.removeChild(this.panel);

    // Remove button container from control stack
    this.container.parentNode?.removeChild(this.container);
  }

  /**
   * Auto-detect layers from the map and populate layerStates
   */
  private autoDetectLayers(): void {
    const style = this.map.getStyle();
    if (!style || !style.layers) {
      return;
    }

    // Get all layer IDs from the map
    const allLayerIds = style.layers.map((layer) => layer.id);

    if (this.targetLayers.length === 0) {
      // No layers specified - auto-detect user-added layers vs background layers
      const userAddedLayers: string[] = [];
      const backgroundLayerIds: string[] = [];

      // Detection priority for INITIAL detection:
      // 1. basemapLayerIds (from basemapStyleUrl) - most reliable
      // 2. Source-based heuristics - works for layers added before OR after control
      // Note: initialLayerIds is NOT used here because it would incorrectly classify
      // user layers added BEFORE the control as basemap layers
      const useBasemapStyleDetection =
        this.hasBasemapLayerIds();

      // Identify which sources are user-added (for source-based heuristic detection)
      const userAddedSourceIds = useBasemapStyleDetection
        ? new Set<string>()
        : this.detectUserAddedSources();

      allLayerIds.forEach((layerId) => {
        const layer = this.map.getLayer(layerId);
        if (!layer) return;

        // Skip drawn layers if excludeDrawnLayers is enabled
        if (this.excludeDrawnLayers && this.isDrawnLayer(layerId)) {
          backgroundLayerIds.push(layerId);
          return;
        }

        // Skip layers matching user-defined exclusion patterns
        if (this.isExcludedByPattern(layerId)) {
          backgroundLayerIds.push(layerId);
          return;
        }

        if (useBasemapStyleDetection) {
          // Use basemap style layer IDs for reliable detection
          if (this.basemapLayerIds!.has(layerId)) {
            // This layer is from the basemap style
            backgroundLayerIds.push(layerId);
          } else {
            // This layer is not in the basemap style - it's user-added
            userAddedLayers.push(layerId);
          }
        } else {
          // Use source-based heuristics
          // Check if this layer uses a user-added source
          const sourceId = (layer as any).source;
          if (sourceId && userAddedSourceIds.has(sourceId)) {
            userAddedLayers.push(layerId);
          } else {
            // Layer uses a basemap source or has no source (like background color layer)
            backgroundLayerIds.push(layerId);
          }
        }
      });

      // Add Background entry if there are background layers
      if (backgroundLayerIds.length > 0) {
        this.state.layerStates["Background"] = {
          visible: true,
          opacity: 1.0,
          name: this.labels.background,
        };
      }

      // Add entries for auto-detected user layers
      userAddedLayers.forEach((layerId) => {
        const layer = this.map.getLayer(layerId);
        if (!layer) return;

        const { visible: isVisible, opacity } = this.readLayerRowState(
          layerId,
          layer.type,
        );
        const friendlyName = this.generateFriendlyName(layerId);

        this.state.layerStates[layerId] = this.mergeWithUserState(layerId, {
          visible: isVisible,
          opacity: opacity,
          name: friendlyName,
        });
      });
    } else {
      // Specific layers requested - separate into user layers + Background
      const userLayers: string[] = [];
      const basemapLayers: string[] = [];

      allLayerIds.forEach((layerId) => {
        // Skip layers matching user-defined exclusion patterns
        if (this.isExcludedByPattern(layerId)) {
          basemapLayers.push(layerId);
          return;
        }

        if (this.targetLayers.includes(layerId)) {
          userLayers.push(layerId);
        } else {
          basemapLayers.push(layerId);
        }
      });

      // Add Background entry if there are basemap layers
      if (basemapLayers.length > 0) {
        this.state.layerStates["Background"] = {
          visible: true,
          opacity: 1.0,
          name: this.labels.background,
        };
      }

      // Add entries for user-specified layers
      userLayers.forEach((layerId) => {
        const layer = this.map.getLayer(layerId);
        if (!layer) return;

        const { visible: isVisible, opacity } = this.readLayerRowState(
          layerId,
          layer.type,
        );
        const friendlyName = this.generateFriendlyName(layerId);

        this.state.layerStates[layerId] = this.mergeWithUserState(layerId, {
          visible: isVisible,
          opacity: opacity,
          name: friendlyName,
        });
      });
    }

    // Detect custom layers from registry
    if (this.customLayerRegistry) {
      const customLayerIds = this.customLayerRegistry.getAllLayerIds();
      customLayerIds.forEach((layerId) => {
        // Skip if already in state
        if (this.state.layerStates[layerId]) return;

        const customState = this.customLayerRegistry!.getLayerState(layerId);
        if (customState) {
          this.state.layerStates[layerId] = {
            visible: customState.visible,
            opacity: customState.opacity,
            name: customState.name,
            isCustomLayer: true,
            customLayerType:
              this.customLayerRegistry!.getSymbolType(layerId) || undefined,
          };
        }
      });
    }

    // Update targetLayers to include detected layers
    this.targetLayers = Object.keys(this.state.layerStates);
  }

  /**
   * Detect which sources are user-added (not from the basemap style)
   * User-added sources are identified by:
   * - Sources that were NOT present when the control was first added
   * - Additionally for sources added later:
   *   - GeoJSON sources with inline data objects (not URL strings)
   *   - Image, video, canvas sources
   *   - Raster, raster-dem, vector sources from non-basemap tile providers
   */
  private detectUserAddedSources(): Set<string> {
    const userAddedSources = new Set<string>();
    const style = this.map.getStyle();
    if (!style || !style.sources) return userAddedSources;

    // First, detect the basemap's domain from sprite/glyphs URLs
    const basemapDomains = new Set<string>();

    // Known basemap providers
    const knownBasemapProviders = [
      "demotiles.maplibre.org",
      "api.maptiler.com",
      "tiles.stadiamaps.com",
      "api.mapbox.com",
      "basemaps.cartocdn.com",
      "tiles.mapbox.com",
      "a.basemaps.cartocdn.com",
      "b.basemaps.cartocdn.com",
      "c.basemaps.cartocdn.com",
      "d.basemaps.cartocdn.com",
      "tiles.arcgis.com",
      "server.arcgisonline.com",
      "services.arcgisonline.com",
    ];

    // Detect domains from sprite/glyphs URLs (these are likely basemap domains)
    const spriteUrl = style.sprite as string | undefined;
    if (spriteUrl && typeof spriteUrl === "string") {
      try {
        const url = new URL(spriteUrl);
        basemapDomains.add(url.hostname);
      } catch {
        /* ignore */
      }
    }
    if (style.glyphs) {
      try {
        const url = new URL(
          style.glyphs.replace("{fontstack}", "x").replace("{range}", "x"),
        );
        basemapDomains.add(url.hostname);
      } catch {
        /* ignore */
      }
    }

    // Check each source
    for (const [sourceId, source] of Object.entries(style.sources)) {
      // If we have a snapshot of initial sources, use that as the primary check
      // Sources that existed when the control was added are basemap sources
      if (this.initialSourceIds && this.initialSourceIds.has(sourceId)) {
        // This source was present in the initial style, it's a basemap source
        continue;
      }

      const src = source as any;
      const sourceType = src.type;

      // Image, video, and canvas sources are always user-added
      if (
        sourceType === "image" ||
        sourceType === "video" ||
        sourceType === "canvas"
      ) {
        userAddedSources.add(sourceId);
        continue;
      }

      // GeoJSON sources with inline data objects are user-added (if added after initial load)
      if (sourceType === "geojson") {
        if (src.data && typeof src.data === "object") {
          userAddedSources.add(sourceId);
        } else if (src.data && typeof src.data === "string") {
          // GeoJSON with URL - check if it's from a basemap domain
          try {
            const url = new URL(src.data);
            const isBasemap =
              knownBasemapProviders.some((p) => url.hostname.includes(p)) ||
              basemapDomains.has(url.hostname);
            if (!isBasemap) {
              userAddedSources.add(sourceId);
            }
          } catch {
            // Relative URL or invalid - assume user-added
            userAddedSources.add(sourceId);
          }
        }
        continue;
      }

      // Check tile URLs for raster, raster-dem, and vector sources
      if (
        sourceType === "raster" ||
        sourceType === "raster-dem" ||
        sourceType === "vector"
      ) {
        const tileUrl = src.url || (src.tiles && src.tiles[0]) || "";
        if (tileUrl) {
          try {
            const url = new URL(tileUrl.replace(/{[^}]+}/g, "0"));
            const hostname = url.hostname;

            // Check if this is a known basemap provider
            const isKnownBasemap = knownBasemapProviders.some(
              (provider) =>
                hostname === provider || hostname.endsWith("." + provider),
            );

            // Check if this matches detected basemap domains
            const matchesBasemapDomain = basemapDomains.has(hostname);

            // If not a basemap source, it's user-added
            if (!isKnownBasemap && !matchesBasemapDomain) {
              userAddedSources.add(sourceId);
            }
          } catch {
            // If URL parsing fails, assume it could be user-added
            userAddedSources.add(sourceId);
          }
        }
      }
    }

    return userAddedSources;
  }

  /**
   * Generate a friendly display name from a layer ID
   */
  private generateFriendlyName(layerId: string): string {
    // Remove common prefixes
    let name = layerId.replace(/^(layer[-_]?|gl[-_]?)/, "");

    // Replace dashes and underscores with spaces
    name = name.replace(/[-_]/g, " ");

    // Capitalize first letter of each word
    name = name.replace(/\b\w/g, (char) => char.toUpperCase());

    return name || layerId; // Fallback to original if empty
  }

  /**
   * Merge auto-detected layer state with user-provided initial state.
   * User-provided values take precedence over detected values.
   */
  private mergeWithUserState(
    layerId: string,
    detected: LayerState,
  ): LayerState {
    const userState = this.initialLayerStates[layerId];
    if (!userState) return detected;

    return {
      visible: userState.visible ?? detected.visible,
      opacity: userState.opacity ?? detected.opacity,
      name: userState.name ?? detected.name,
      ...(userState.isCustomLayer !== undefined && {
        isCustomLayer: userState.isCustomLayer,
      }),
      ...(userState.customLayerType !== undefined && {
        customLayerType: userState.customLayerType,
      }),
    };
  }

  /**
   * Check if a layer ID belongs to a drawing library (Geoman, Mapbox GL Draw, etc.)
   * @param layerId The layer ID to check
   * @returns true if the layer is from a drawing library
   */
  private isDrawnLayer(layerId: string): boolean {
    const drawnLayerPatterns = [
      // Drawing libraries
      /^gm[-_\s]/i, // Geoman (gm-main-*, gm_*, Gm Temporary...)
      /^gl-draw[-_]/i, // Mapbox GL Draw
      /^mapbox-gl-draw[-_]/i, // Mapbox GL Draw alternative
      /^terra-draw[-_]/i, // Terra Draw
      /^maplibre-gl-draw[-_]/i, // MapLibre GL Draw
      /^draw[-_]layer/i, // Generic draw layers
      // maplibre-gl-components internal layers
      /^measure-/i, // MeasureControl (measure-{id}-fill, measure-{id}-line)
      /^pmtiles-source-/i, // PMTilesLayerControl (managed via adapter)
      /^stac-search-footprints/i, // StacSearchControl footprint layers
    ];

    return drawnLayerPatterns.some((pattern) => pattern.test(layerId));
  }

  /**
   * Convert wildcard patterns (e.g., '*-temp-*', 'debug-*') to RegExp objects
   */
  private wildcardPatternsToRegex(patterns: string[]): RegExp[] {
    return patterns.map((pattern) => {
      // Escape special regex characters except *
      const escaped = pattern.replace(/[.+?^${}()|[\]\\]/g, "\\$&");
      // Convert * to .* for wildcard matching
      const regexStr = escaped.replace(/\*/g, ".*");
      return new RegExp(`^${regexStr}$`, "i");
    });
  }

  /**
   * Check if a layer matches any of the user-defined exclusion patterns
   */
  private isExcludedByPattern(layerId: string): boolean {
    return this.excludeLayerPatterns.some((pattern) => pattern.test(layerId));
  }

  /**
   * Create the main container element
   */
  private createContainer(): HTMLDivElement {
    const container = document.createElement("div");
    container.className =
      "maplibregl-ctrl maplibregl-ctrl-group maplibregl-ctrl-layer-control";
    return container;
  }

  /**
   * Create the toggle button
   */
  private createToggleButton(): HTMLButtonElement {
    const button = document.createElement("button");
    button.type = "button";
    button.title = this.labels.toggleButton;
    button.setAttribute("aria-label", this.labels.toggleButton);

    // Create layers icon (SVG)
    const icon = document.createElement("span");
    icon.className = "layer-control-icon";
    icon.innerHTML =
      '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" ' +
      'fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
      '<polygon points="12 3 3 8.25 12 13.5 21 8.25 12 3"></polygon>' +
      '<polyline points="3 12.75 12 18 21 12.75"></polyline>' +
      '<polyline points="3 17.25 12 22 21 17.25"></polyline>' +
      "</svg>";

    button.appendChild(icon);
    return button;
  }

  /**
   * Create the panel element
   */
  private createPanel(): HTMLDivElement {
    const panel = document.createElement("div");
    panel.className = "layer-control-panel";

    // Set initial width directly on the element. The max height is computed
    // dynamically in updatePanelPosition so the panel fills the available
    // vertical space.
    panel.style.width = `${this.state.panelWidth}px`;
    if (this.maxPanelHeight != null) {
      panel.style.maxHeight = `${this.maxPanelHeight}px`;
    }

    if (!this.state.collapsed) {
      panel.classList.add("expanded");
    }

    // Add header
    const header = this.createPanelHeader();
    panel.appendChild(header);

    // Add action buttons (Show All / Hide All)
    const actionButtons = this.createActionButtons();
    panel.appendChild(actionButtons);

    // Add draggable edge handles (both sides) for resizing the panel width
    panel.appendChild(this.createResizeHandle("left"));
    panel.appendChild(this.createResizeHandle("right"));

    return panel;
  }

  /**
   * Create a draggable edge handle for resizing the panel width. A handle is
   * added on each side so the panel can be resized by dragging either edge,
   * like a conventional resizable window.
   *
   * @param side Which physical edge of the panel the handle sits on
   */
  private createResizeHandle(side: "left" | "right"): HTMLDivElement {
    const handle = document.createElement("div");
    handle.className = `layer-control-resize-handle layer-control-resize-handle-${side}`;
    handle.title = this.labels.resizeHandle;
    handle.setAttribute("role", "separator");
    handle.setAttribute("aria-orientation", "vertical");
    this.resizeHandleEls.push(handle);
    this.setupResizeHandleEvents(handle, side);
    return handle;
  }

  /**
   * Wire pointer events for an edge resize handle.
   *
   * @param handle The handle element
   * @param side Which physical edge of the panel the handle sits on
   */
  private setupResizeHandleEvents(
    handle: HTMLDivElement,
    side: "left" | "right",
  ): void {
    handle.addEventListener("pointerdown", (event) => {
      event.preventDefault();
      event.stopPropagation();
      this.isPanelResizing = true;
      this.panelResizeEdge = side;
      this.panelResizeStartX = event.clientX;
      this.panelResizeStartWidth = this.state.panelWidth;
      // Remember the current offset of the anchored edge so we can keep the
      // opposite (free) edge fixed when the anchored edge is dragged.
      this.panelResizeStartOffset =
        parseFloat(this.panel.style[this.panelAnchorSide]) || 0;
      handle.setPointerCapture(event.pointerId);
      this.panel.classList.add("resizing-active");
    });

    handle.addEventListener("pointermove", (event) => {
      if (!this.isPanelResizing) return;
      this.resizePanelFromPointer(event.clientX);
    });

    const endResize = (event: PointerEvent) => {
      if (!this.isPanelResizing) return;
      if (event.pointerId !== undefined) {
        try {
          handle.releasePointerCapture(event.pointerId);
        } catch {
          // Ignore release errors
        }
      }
      this.isPanelResizing = false;
      this.panelResizeStartX = null;
      this.panelResizeStartWidth = null;
      this.panel.classList.remove("resizing-active");
    };

    handle.addEventListener("pointerup", endResize);
    handle.addEventListener("pointercancel", endResize);
    handle.addEventListener("lostpointercapture", endResize);

    // Double-click resets to the default/initial width
    handle.addEventListener("dblclick", (event) => {
      event.preventDefault();
      event.stopPropagation();
      this.applyPanelWidth(this.initialPanelWidth, true);
    });
  }

  /**
   * Compute and apply a new panel width from the pointer position during an
   * edge drag. Dragging the free edge changes the width while the anchored
   * edge stays put; dragging the anchored edge shifts the anchor so the free
   * edge stays put — both feel like resizing a normal window.
   */
  private resizePanelFromPointer(clientX: number): void {
    const dx = clientX - (this.panelResizeStartX ?? clientX);
    const startWidth = this.panelResizeStartWidth ?? this.state.panelWidth;

    // Dragging the left edge left widens; dragging the right edge right widens.
    const desiredWidth =
      this.panelResizeEdge === "left" ? startWidth - dx : startWidth + dx;
    const clamped = Math.round(
      Math.min(this.maxPanelWidth, Math.max(this.minPanelWidth, desiredWidth)),
    );

    // When the dragged edge is the anchored edge, move the anchor so the
    // opposite edge does not drift.
    if (this.panelResizeEdge === this.panelAnchorSide) {
      let appliedDelta = clamped - startWidth;
      let newOffset = this.panelResizeStartOffset - appliedDelta;
      if (newOffset < 0) {
        // Don't push the panel past the map edge; cap the growth instead.
        newOffset = 0;
        appliedDelta = this.panelResizeStartOffset;
      }
      const finalWidth = Math.round(
        Math.min(
          this.maxPanelWidth,
          Math.max(this.minPanelWidth, startWidth + appliedDelta),
        ),
      );
      this.applyPanelWidth(finalWidth, true);
      this.panel.style[this.panelAnchorSide] = `${newOffset}px`;
    } else {
      this.applyPanelWidth(clamped, true);
    }
  }

  /**
   * Record which panel edge is anchored to the control corner, based on the
   * corner the control occupies. Right corners anchor the right edge (panel
   * grows leftward); left corners anchor the left edge (panel grows rightward).
   */
  private updatePanelAnchorSide(
    position: "top-left" | "top-right" | "bottom-left" | "bottom-right",
  ): void {
    this.panelAnchorSide =
      position === "top-right" || position === "bottom-right"
        ? "right"
        : "left";
  }

  /**
   * Detect which corner the control is positioned in
   * @returns The position: 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right'
   */
  private getControlPosition():
    | "top-left"
    | "top-right"
    | "bottom-left"
    | "bottom-right" {
    const parent = this.container.parentElement;
    if (!parent) return "top-right"; // Default

    if (parent.classList.contains("maplibregl-ctrl-top-left"))
      return "top-left";
    if (parent.classList.contains("maplibregl-ctrl-top-right"))
      return "top-right";
    if (parent.classList.contains("maplibregl-ctrl-bottom-left"))
      return "bottom-left";
    if (parent.classList.contains("maplibregl-ctrl-bottom-right"))
      return "bottom-right";

    return "top-right"; // Default
  }

  /**
   * Update the panel position based on button location and control corner
   * Positions the panel next to the button, expanding in the appropriate direction
   */
  private updatePanelPosition(): void {
    if (!this.button || !this.panel || !this.mapContainer) return;

    const buttonRect = this.button.getBoundingClientRect();
    const mapRect = this.mapContainer.getBoundingClientRect();
    const position = this.getControlPosition();

    // Track which edge is anchored to the control corner (for edge-drag resize)
    this.updatePanelAnchorSide(position);

    // Calculate button position relative to map container
    const buttonTop = buttonRect.top - mapRect.top;
    const buttonBottom = mapRect.bottom - buttonRect.bottom;
    const buttonLeft = buttonRect.left - mapRect.left;
    const buttonRight = mapRect.right - buttonRect.right;

    const panelGap = 5; // Gap between button and panel

    // Reset all positioning
    this.panel.style.top = "";
    this.panel.style.bottom = "";
    this.panel.style.left = "";
    this.panel.style.right = "";

    switch (position) {
      case "top-left":
        // Panel expands down and to the right
        this.panel.style.top = `${buttonTop + buttonRect.height + panelGap}px`;
        this.panel.style.left = `${buttonLeft}px`;
        break;

      case "top-right":
        // Panel expands down and to the left
        this.panel.style.top = `${buttonTop + buttonRect.height + panelGap}px`;
        this.panel.style.right = `${buttonRight}px`;
        break;

      case "bottom-left":
        // Panel expands up and to the right
        this.panel.style.bottom = `${buttonBottom + buttonRect.height + panelGap}px`;
        this.panel.style.left = `${buttonLeft}px`;
        break;

      case "bottom-right":
        // Panel expands up and to the left
        this.panel.style.bottom = `${buttonBottom + buttonRect.height + panelGap}px`;
        this.panel.style.right = `${buttonRight}px`;
        break;
    }

    // Let the panel use all the available vertical space in the map container
    // so a long layer list fills the space before a scrollbar appears, rather
    // than being capped at a fixed height. A user-provided panelMaxHeight still
    // caps the panel.
    const edgeMargin = 8; // keep the panel off the opposite map edge
    const isTopAnchored = position === "top-left" || position === "top-right";
    const occupiedFromEdge = isTopAnchored
      ? buttonTop + buttonRect.height + panelGap
      : buttonBottom + buttonRect.height + panelGap;
    const availableHeight = Math.max(
      120,
      Math.round(mapRect.height - occupiedFromEdge - edgeMargin),
    );
    const maxHeight =
      this.maxPanelHeight != null
        ? Math.min(this.maxPanelHeight, availableHeight)
        : availableHeight;
    this.panel.style.maxHeight = `${maxHeight}px`;
  }

  /**
   * Create action buttons for Show All / Hide All
   */
  private createActionButtons(): HTMLElement {
    const container = document.createElement("div");
    container.className = "layer-control-actions";

    const showAllBtn = document.createElement("button");
    showAllBtn.type = "button";
    showAllBtn.className = "layer-control-action-btn";
    showAllBtn.textContent = this.labels.showAll;
    showAllBtn.title = this.labels.showAllTitle;
    showAllBtn.addEventListener("click", () =>
      this.setAllLayersVisibility(true),
    );

    const hideAllBtn = document.createElement("button");
    hideAllBtn.type = "button";
    hideAllBtn.className = "layer-control-action-btn";
    hideAllBtn.textContent = this.labels.hideAll;
    hideAllBtn.title = this.labels.hideAllTitle;
    hideAllBtn.addEventListener("click", () =>
      this.setAllLayersVisibility(false),
    );

    container.appendChild(showAllBtn);
    container.appendChild(hideAllBtn);

    return container;
  }

  /**
   * Set visibility of all layers
   */
  private setAllLayersVisibility(visible: boolean): void {
    // A hidden group would keep its layers hidden, so Show All / Hide All
    // covers the groups as well.
    this.groupStates.forEach((_group, groupId) => {
      this.setGroupVisibility(groupId, visible);
    });

    Object.keys(this.state.layerStates).forEach((layerId) => {
      // Use toggleLayerVisibility which handles both native and custom layers
      this.toggleLayerVisibility(layerId, visible);

      // Update checkbox in UI
      const itemEl = this.panel.querySelector(`[data-layer-id="${layerId}"]`);
      if (itemEl) {
        const checkbox = itemEl.querySelector(
          ".layer-control-checkbox",
        ) as HTMLInputElement;
        if (checkbox) {
          checkbox.checked = visible;
          checkbox.indeterminate = false;
        }
      }
    });
  }

  /**
   * Create the panel header with the title. Panel width is adjusted by
   * dragging either edge of the panel (see createResizeHandle).
   */
  private createPanelHeader(): HTMLElement {
    const header = document.createElement("div");
    header.className = "layer-control-panel-header";

    const title = document.createElement("span");
    title.className = "layer-control-panel-title";
    title.textContent = this.labels.panelTitle;
    header.appendChild(title);

    return header;
  }

  /**
   * Apply panel width (clamped to min/max)
   */
  private applyPanelWidth(width: number, immediate = false): void {
    const clamped = Math.round(
      Math.min(this.maxPanelWidth, Math.max(this.minPanelWidth, width)),
    );

    const applyWidth = () => {
      this.state.panelWidth = clamped;
      const px = `${clamped}px`;
      this.panel.style.width = px;
    };

    if (immediate) {
      applyWidth();
      return;
    }

    if (this.widthFrame) {
      cancelAnimationFrame(this.widthFrame);
    }
    this.widthFrame = requestAnimationFrame(() => {
      applyWidth();
      this.widthFrame = null;
    });
  }

  /**
   * Setup main event listeners
   */
  private setupEventListeners(): void {
    // Toggle button click
    this.button.addEventListener("click", () => this.toggle());

    // Click outside to close panel and context menu
    document.addEventListener("click", (e) => {
      const target = e.target as Node;

      // Close context menu if clicking outside of it
      if (this.contextMenuEl && this.state.contextMenu.visible) {
        if (!this.contextMenuEl.contains(target)) {
          this.hideContextMenu();
        }
      }

      // Close panel if clicking outside
      if (!this.container.contains(target) && !this.panel.contains(target)) {
        this.collapse();
      }
    });

    // Update panel position on window resize
    this.resizeHandler = () => {
      if (!this.state.collapsed) {
        this.updatePanelPosition();
      }
    };
    window.addEventListener("resize", this.resizeHandler);

    // Update panel position on map resize (e.g., sidebar toggle)
    this.mapResizeHandler = () => {
      if (!this.state.collapsed) {
        this.updatePanelPosition();
      }
    };
    this.map.on("resize", this.mapResizeHandler);

    // Listen for map layer changes
    this.setupLayerChangeListeners();
  }

  /**
   * Setup listeners for map layer changes
   */
  private setupLayerChangeListeners(): void {
    const listen = <T extends keyof MapEventType>(
      type: T,
      fn: (e: MapEventType[T]) => void,
    ): void => {
      this.map.on(type, fn);
      this.mapLayerListeners.push([
        type,
        fn as (e: MapEventType[keyof MapEventType]) => void,
      ]);
    };

    listen("styledata", () => {
      setTimeout(() => {
        this.updateLayerStatesFromMap();
        this.checkForNewLayers();
        this.updateFillSymbols();
        this.refreshLayerCategories();
      }, 100);
    });

    // Observe updated image pixels after the next completed map render.
    listen("idle", () => this.updateFillSymbols());

    listen("data", (e) => {
      if ("sourceDataType" in e && e.sourceDataType === "content") {
        setTimeout(() => {
          this.updateLayerStatesFromMap();
          this.checkForNewLayers();
        }, 100);
      }
    });

    listen("sourcedata", (e) => {
      if (e.sourceDataType === "metadata") {
        setTimeout(() => {
          this.checkForNewLayers();
        }, 150);
      }
    });

    // Subscribe to custom layer registry changes
    if (this.customLayerRegistry) {
      this.customLayerUnsubscribe = this.customLayerRegistry.onChange(
        (event, layerId) => {
          // If a previously removed layer is re-added, allow it to appear again
          if (event === "add" && layerId) {
            this.removedCustomLayerIds.delete(layerId);
          }
          setTimeout(() => this.checkForNewLayers(), 100);
        },
      );
    }
  }

  /**
   * Toggle panel expanded/collapsed state
   */
  private toggle(): void {
    if (this.state.collapsed) {
      this.expand();
    } else {
      this.collapse();
    }
  }

  /**
   * Whether the panel is collapsed (closed). Before the control is added to a
   * map this reflects the `collapsed` option.
   * @returns True while the panel is closed
   */
  isCollapsed(): boolean {
    return this.state.collapsed;
  }

  /**
   * Expand (open) the panel. Before the control is added to a map this only
   * records the state, and the panel opens when it is built.
   */
  expand(): void {
    this.state.collapsed = false;
    if (!this.panel) return;
    this.panel.classList.add("expanded");
    this.updatePanelPosition();
  }

  /**
   * Collapse (close) the panel.
   */
  collapse(): void {
    this.state.collapsed = true;
    this.panel?.classList.remove("expanded");
  }

  /**
   * Update a layer row's visibility, opacity and name in place, without
   * touching the map or firing any callback. Use it to mirror changes made
   * outside the control (for example by an application store that owns layer
   * state) into an already-built panel without rebuilding it.
   *
   * Only layers the control already lists are updated, with one exception:
   * `"Background"` adds the Background row when the control has none (a style
   * whose basemap lives in style imports has no root basemap layers to detect,
   * so the control would otherwise show no Background row).
   *
   * Until the control has listed the map's layers (during `onAdd`, and while a
   * `basemapStyleUrl` fetch is in flight) the update is queued and applied
   * once they are listed, since seeding state earlier would stop the control
   * from detecting layers on its own.
   *
   * @param layerId The layer ID, or `"Background"` for the basemap row
   * @param state The fields to change; omitted fields keep their value
   * @returns True if a layer state was updated, created or queued; false
   *   before the control is added to a map or for a layer it does not list
   */
  setLayerState(layerId: string, state: Partial<Pick<LayerState, "visible" | "opacity" | "name">>): boolean {
    if (!this.panel) return false;
    if (!this.layersListed) {
      const queued = { ...this.pendingLayerStates.get(layerId) };
      // Merge only defined fields, matching how an applied update treats them.
      if (state.visible !== undefined) queued.visible = state.visible;
      if (state.opacity !== undefined) queued.opacity = state.opacity;
      if (state.name !== undefined) queued.name = state.name;
      this.pendingLayerStates.set(layerId, queued);
      return true;
    }
    let current = this.state.layerStates[layerId];
    if (!current) {
      if (layerId !== "Background") return false;
      current = this.state.layerStates.Background = {
        visible: state.visible ?? true,
        opacity: state.opacity ?? 1,
        name: state.name ?? this.labels.background,
      };
      this.buildLayerItems();
    }
    if (state.visible !== undefined) current.visible = state.visible;
    if (state.opacity !== undefined) current.opacity = state.opacity;
    if (state.name !== undefined) {
      current.name = state.name;
      // A context-menu rename is cached and wins on the next rebuild.
      if (this.state.customLayerNames.has(layerId)) {
        this.state.customLayerNames.set(layerId, state.name);
      }
    }

    for (const item of this.rowsByLayerId().get(layerId) ?? []) {
      const checkbox = item.querySelector<HTMLInputElement>(
        ":scope > .layer-control-row > .layer-control-checkbox",
      );
      if (checkbox) checkbox.checked = current.visible;
      const slider = item.querySelector<HTMLInputElement>(
        ":scope > .layer-control-row > .layer-control-opacity",
      );
      if (slider) {
        slider.value = String(current.opacity);
        slider.title = this.labels.opacityTitle(
          Math.round(current.opacity * 100),
        );
      }
      const name = item.querySelector<HTMLElement>(
        ":scope > .layer-control-row > .layer-control-name",
      );
      if (name) {
        name.textContent = current.name;
        name.title = current.name;
      }
    }
    return true;
  }

  /**
   * Mark the map's layers as listed and apply setLayerState calls queued
   * before then.
   */
  private finishListing(): void {
    this.layersListed = true;
    const pending = [...this.pendingLayerStates];
    this.pendingLayerStates.clear();
    for (const [layerId, state] of pending) this.setLayerState(layerId, state);
  }

  /**
   * Set the order the panel lists layers in, then redraw the rows.
   *
   * Layers whose native MapLibre layers are on the map are always listed in
   * map stacking order; this order applies to the rest (custom-adapter layers
   * with nothing on the map yet, such as hidden ones). Use it to put the panel
   * back after an application refused a drag or context-menu move, since the
   * control has already moved the row by then. Layers not listed keep their
   * relative order after the listed ones, and Background stays at the bottom.
   * A hidden custom layer whose adapter has other layers on the map keeps its
   * slot beside them in that adapter's list, since the adapter is the source of
   * truth for where it sits; this order breaks the remaining ties.
   *
   * @param layerIds Layer IDs, top of the panel first
   */
  setLayerOrder(layerIds: readonly string[]): void {
    const states = this.state.layerStates;
    const order: string[] = [];
    const seen = new Set<string>(["Background"]);
    for (const id of [...layerIds, ...Object.keys(states)]) {
      if (id in states && !seen.has(id)) {
        seen.add(id);
        order.push(id);
      }
    }
    // Kept as a list: object key order cannot hold integer-like IDs in order.
    this.layerOrderHint = order;
    const ordered: LayerStates = {};
    if ("Background" in states) ordered.Background = states.Background;
    for (const id of order) ordered[id] = states[id];
    this.state.layerStates = ordered;
    if (this.panel) this.buildLayerItems();
  }

  /**
   * Build layer items (called initially and when layers change)
   */
  private buildLayerItems(): void {
    // Clear existing items (a group element takes its nested items with it)
    const existingItems = this.panel.querySelectorAll(
      ".layer-control-item, .layer-control-group",
    );
    existingItems.forEach((item) => item.remove());
    this.styleEditors.clear();

    // Render in map stacking order: the top of the panel is the top-most layer
    // (highest z-index, rendered last) and the bottom is the lowest. The
    // Background group always sits at the very bottom, matching the basemap
    // being the bottom-most map layer. Iterating layerStates in insertion order
    // would instead put Background on top and reverse the user layers, so the
    // panel order would not match the actual map order (issue #449).
    const orderedLayerIds = this.getUserLayerIdsInMapOrder();

    // Include any user layers that map-order detection did not capture (e.g.
    // transient states where the layer is not yet on the map) so nothing
    // silently disappears from the panel.
    const captured = new Set(orderedLayerIds);
    for (const layerId of Object.keys(this.state.layerStates)) {
      if (layerId !== "Background" && !captured.has(layerId)) {
        orderedLayerIds.push(layerId);
      }
    }

    // Background always renders last so it appears at the bottom of the panel.
    if (this.state.layerStates["Background"]) {
      orderedLayerIds.push("Background");
    }

    this.groupStates = new Map(
      (this.customLayerRegistry?.getGroups() ?? []).map((group) => [
        group.id,
        { ...group },
      ]),
    );
    this.groupStructureKey = this.computeGroupStructureKey(this.groupStates);

    // Group elements created so far in this build, keyed by group ID, so each
    // group renders once, at the position of its top-most layer.
    const groupContainers = new Map<string, HTMLElement>();

    // Add items for all layers in our state. The Background group is a synthetic
    // entry (not a real target layer), so it always renders when present even
    // when an explicit targetLayers list is in use; otherwise restricting the
    // control to specific layers would hide the basemap group entirely.
    orderedLayerIds.forEach((layerId) => {
      const state = this.state.layerStates[layerId];
      if (!state) {
        return;
      }
      if (
        layerId === "Background" ||
        this.targetLayers.length === 0 ||
        this.targetLayers.includes(layerId)
      ) {
        const container =
          layerId === "Background"
            ? this.panel
            : this.getGroupContainer(
                this.getLayerGroupIdOf(layerId),
                groupContainers,
                new Set(),
              );
        this.addLayerItem(layerId, state, container);
      }
    });
  }

  /**
   * Get the ID of the group a layer belongs to, ignoring a group ID that no
   * adapter defines.
   * @param layerId The layer ID
   * @returns The group ID, or undefined when the layer is ungrouped
   */
  private getLayerGroupIdOf(layerId: string): string | undefined {
    if (this.groupStates.size === 0) return undefined;
    const groupId = this.customLayerRegistry?.getLayerGroupId(layerId);
    return groupId !== undefined && this.groupStates.has(groupId)
      ? groupId
      : undefined;
  }

  /**
   * Get the element a group's rows go into, creating the group (and any
   * enclosing groups) on first use.
   * @param groupId The group ID, or undefined for the panel's top level
   * @param containers Group child containers already created in this build
   * @param visiting Groups on the current parent chain, to stop on a cycle
   * @returns The element to append the group's rows to
   */
  private getGroupContainer(
    groupId: string | undefined,
    containers: Map<string, HTMLElement>,
    visiting: Set<string>,
  ): HTMLElement {
    if (groupId === undefined) return this.panel;
    const existing = containers.get(groupId);
    if (existing) return existing;
    const group = this.groupStates.get(groupId);
    if (!group || visiting.has(groupId)) return this.panel;
    visiting.add(groupId);

    const parentId =
      group.parentId !== undefined && this.groupStates.has(group.parentId)
        ? group.parentId
        : undefined;
    const parent = this.getGroupContainer(parentId, containers, visiting);
    const { element, children } = this.createGroupItem(group);
    parent.appendChild(element);
    containers.set(groupId, children);
    return children;
  }

  /**
   * Summarize the group structure the panel is built from: each group's ID
   * and parent, and each layer's group. A change to any of these needs a
   * rebuild; a change to a group's name, visibility, opacity, or collapsed
   * state does not.
   * @param groups The groups to summarize
   * @returns A string that changes whenever the structure does
   */
  private computeGroupStructureKey(groups: Map<string, LayerGroupState>): string {
    if (groups.size === 0) return "";
    const memberships = Object.keys(this.state.layerStates)
      .filter((layerId) => layerId !== "Background")
      .map((layerId) => [
        layerId,
        this.customLayerRegistry?.getLayerGroupId(layerId) ?? null,
      ]);
    return JSON.stringify({
      groups: Array.from(groups.values(), (group) => [
        group.id,
        group.parentId ?? null,
      ]),
      memberships,
    });
  }

  /**
   * Create the element for a layer group: a header row with a collapse
   * toggle, visibility checkbox, name, and opacity slider, followed by a
   * container for the group's layers and nested groups.
   * @param group The group to render
   * @returns The group element and its child container
   */
  private createGroupItem(group: LayerGroupState): {
    element: HTMLElement;
    children: HTMLElement;
  } {
    const element = document.createElement("div");
    element.className = "layer-control-group";
    element.setAttribute("data-group-id", group.id);

    const row = document.createElement("div");
    row.className = "layer-control-row layer-control-group-row";

    // Groups are not draggable; keep the rows aligned with the layer rows.
    if (this.enableDragAndDrop) {
      row.appendChild(this.createDisabledDragHandle());
    }

    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.className = "layer-control-checkbox layer-control-group-checkbox";
    checkbox.addEventListener("change", () => {
      this.setGroupVisibility(group.id, checkbox.checked);
    });
    row.appendChild(checkbox);

    if (this.showLayerSymbol) {
      const symbol = document.createElement("span");
      symbol.className = "layer-control-symbol layer-control-group-symbol";
      symbol.innerHTML = `<svg viewBox="0 0 16 16" aria-hidden="true">
        <path d="M1.5 3.5h4.5l1.5 1.5h7v8.5h-13z" fill="#f2c94c" stroke="#b8902a" stroke-width="1"/>
      </svg>`;
      symbol.title = this.labels.layerGroup;
      row.appendChild(symbol);
    }

    const name = document.createElement("span");
    name.className = "layer-control-name layer-control-group-name";
    row.appendChild(name);

    if (this.showOpacitySlider) {
      const opacity = document.createElement("input");
      opacity.type = "range";
      opacity.className = "layer-control-opacity layer-control-group-opacity";
      opacity.min = "0";
      opacity.max = "1";
      opacity.step = "0.01";
      opacity.addEventListener("mousedown", () => {
        this.state.userInteractingWithSlider = true;
      });
      opacity.addEventListener("mouseup", () => {
        this.state.userInteractingWithSlider = false;
      });
      opacity.addEventListener("input", () => {
        this.setGroupOpacity(group.id, parseFloat(opacity.value));
      });
      // Double-click to enter an exact opacity percentage (0-100)
      opacity.addEventListener("dblclick", (event) => {
        event.preventDefault();
        this.showOpacityInput(opacity, (value) =>
          this.setGroupOpacity(group.id, value),
        );
      });
      row.appendChild(opacity);
    }

    // The collapse toggle sits at the end of the row, in the slot the layer
    // rows give their style button, so the group's checkbox and slider line
    // up with the layers' own.
    const toggle = document.createElement("button");
    toggle.type = "button";
    toggle.className = "layer-control-group-toggle";
    toggle.innerHTML = `<svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
      <path d="M6 4l4 4-4 4z"/>
    </svg>`;
    toggle.addEventListener("click", (e) => {
      e.stopPropagation();
      this.setGroupCollapsed(group.id, !this.groupStates.get(group.id)?.collapsed);
    });
    row.appendChild(toggle);

    const children = document.createElement("div");
    children.className = "layer-control-group-children";

    element.appendChild(row);
    element.appendChild(children);
    this.updateGroupElement(element, group);

    return { element, children };
  }

  /**
   * Show a group's state on its element.
   * @param element The group element
   * @param group The group state to show
   */
  private updateGroupElement(element: HTMLElement, group: LayerGroupState): void {
    element.classList.toggle("collapsed", group.collapsed);
    element.classList.toggle("layer-control-group-hidden", !group.visible);

    const row = element.querySelector(":scope > .layer-control-group-row");
    if (!row) return;

    const toggle = row.querySelector(
      ".layer-control-group-toggle",
    ) as HTMLButtonElement | null;
    if (toggle) {
      toggle.setAttribute("aria-expanded", String(!group.collapsed));
      toggle.title = group.collapsed
        ? this.labels.expandGroup
        : this.labels.collapseGroup;
      toggle.setAttribute(
        "aria-label",
        group.collapsed
          ? this.labels.expandGroupAriaLabel(group.name)
          : this.labels.collapseGroupAriaLabel(group.name),
      );
    }

    const checkbox = row.querySelector(
      ".layer-control-group-checkbox",
    ) as HTMLInputElement | null;
    if (checkbox) checkbox.checked = group.visible;

    const name = row.querySelector(".layer-control-group-name") as HTMLElement | null;
    if (name) {
      name.textContent = group.name;
      name.title = group.name;
    }

    const opacity = row.querySelector(
      ".layer-control-group-opacity",
    ) as HTMLInputElement | null;
    if (opacity) {
      opacity.value = String(group.opacity);
      opacity.title = this.labels.opacityTitle(Math.round(group.opacity * 100));
    }
  }

  /**
   * Get the element of a rendered group.
   * @param groupId The group ID
   * @returns The group element, or null when the group is not rendered
   */
  private getGroupElement(groupId: string): HTMLElement | null {
    const groups = this.panel.querySelectorAll(".layer-control-group");
    for (const element of Array.from(groups)) {
      if ((element as HTMLElement).dataset.groupId === groupId) {
        return element as HTMLElement;
      }
    }
    return null;
  }

  /**
   * Remove group elements left without any layer row, e.g. after their last
   * layer was removed.
   */
  private pruneEmptyGroups(): void {
    const groups = Array.from(this.panel.querySelectorAll(".layer-control-group"));
    // Innermost groups come last in document order; prune them first so an
    // enclosing group emptied by the removal is pruned too.
    for (const element of groups.reverse()) {
      if (!element.querySelector(".layer-control-item")) element.remove();
    }
  }

  /**
   * Set a group's visibility from the panel and report it to its adapter.
   * @param groupId The group ID
   * @param visible Whether the group should be visible
   */
  private setGroupVisibility(groupId: string, visible: boolean): void {
    const group = this.groupStates.get(groupId);
    if (!group) return;
    group.visible = visible;
    const element = this.getGroupElement(groupId);
    if (element) this.updateGroupElement(element, group);

    this.state.isStyleOperationInProgress = true;
    this.customLayerRegistry?.setGroupVisibility(groupId, visible);
    setTimeout(() => {
      this.state.isStyleOperationInProgress = false;
    }, 200);
  }

  /**
   * Set a group's opacity from the panel and report it to its adapter.
   * @param groupId The group ID
   * @param opacity The opacity value (0-1)
   */
  private setGroupOpacity(groupId: string, opacity: number): void {
    const group = this.groupStates.get(groupId);
    if (!group) return;
    group.opacity = opacity;
    const element = this.getGroupElement(groupId);
    if (element) this.updateGroupElement(element, group);

    this.state.isStyleOperationInProgress = true;
    this.customLayerRegistry?.setGroupOpacity(groupId, opacity);
    setTimeout(() => {
      this.state.isStyleOperationInProgress = false;
    }, 200);
  }

  /**
   * Collapse or expand a group in the panel and report it to its adapter.
   * @param groupId The group ID
   * @param collapsed Whether the group should be collapsed
   */
  private setGroupCollapsed(groupId: string, collapsed: boolean): void {
    const group = this.groupStates.get(groupId);
    if (!group) return;
    group.collapsed = collapsed;
    const element = this.getGroupElement(groupId);
    if (element) this.updateGroupElement(element, group);
    this.customLayerRegistry?.setGroupCollapsed(groupId, collapsed);
  }

  /**
   * Re-read the layer groups from the custom layer adapters. Call this after
   * groups change outside the control. The panel is rebuilt when a group was
   * added, removed, or re-parented, or a layer changed group; otherwise the
   * group rows' name, visibility, opacity, and collapsed state are updated in
   * place.
   */
  refreshGroups(): void {
    if (!this.panel) return;
    const next = new Map(
      (this.customLayerRegistry?.getGroups() ?? []).map((group) => [
        group.id,
        { ...group },
      ]),
    );
    if (this.computeGroupStructureKey(next) !== this.groupStructureKey) {
      this.buildLayerItems();
      return;
    }
    this.groupStates = next;
    next.forEach((group, groupId) => {
      const element = this.getGroupElement(groupId);
      if (element) this.updateGroupElement(element, group);
    });
  }

  /**
   * Add a single layer item to the panel
   */
  private addLayerItem(
    layerId: string,
    state: LayerState,
    container: HTMLElement = this.panel,
  ): void {
    const item = document.createElement("div");
    item.className = "layer-control-item";
    item.setAttribute("data-layer-id", layerId);

    const row = document.createElement("div");
    row.className = "layer-control-row";

    // Add drag handle (disabled for Background layer for alignment)
    if (this.enableDragAndDrop) {
      if (layerId === "Background") {
        const disabledHandle = this.createDisabledDragHandle();
        row.appendChild(disabledHandle);
      } else {
        const dragHandle = this.createDragHandle(layerId);
        row.appendChild(dragHandle);
      }
    }

    // Visibility checkbox
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.className = "layer-control-checkbox";
    checkbox.checked = state.visible;
    checkbox.addEventListener("change", () => {
      this.toggleLayerVisibility(layerId, checkbox.checked);
    });

    // Layer name - use custom name if set
    const displayName =
      this.state.customLayerNames.get(layerId) || state.name || layerId;
    const name = document.createElement("span");
    name.className = "layer-control-name";
    name.textContent = displayName;
    name.title = displayName;

    row.appendChild(checkbox);

    // Add layer symbol (if enabled)
    if (this.showLayerSymbol) {
      if (layerId === "Background") {
        // Special stacked layers symbol for background group
        const symbol = this.createBackgroundGroupSymbol();
        row.appendChild(symbol);
      } else {
        const symbol = this.createLayerSymbol(layerId);
        if (symbol) {
          row.appendChild(symbol);
        }
      }
    }

    row.appendChild(name);

    // Opacity slider (conditionally shown)
    if (this.showOpacitySlider) {
      const opacity = document.createElement("input");
      opacity.type = "range";
      opacity.className = "layer-control-opacity";
      opacity.min = "0";
      opacity.max = "1";
      opacity.step = "0.01";
      opacity.value = String(state.opacity);
      opacity.title = this.labels.opacityTitle(Math.round(state.opacity * 100));

      // Handle slider interaction tracking
      opacity.addEventListener("mousedown", () => {
        this.state.userInteractingWithSlider = true;
      });
      opacity.addEventListener("mouseup", () => {
        this.state.userInteractingWithSlider = false;
      });

      opacity.addEventListener("input", () => {
        this.changeLayerOpacity(layerId, parseFloat(opacity.value));
        opacity.title = this.labels.opacityTitle(
          Math.round(parseFloat(opacity.value) * 100),
        );
      });

      // Double-click to enter an exact opacity percentage (0-100)
      opacity.addEventListener("dblclick", (event) => {
        event.preventDefault();
        this.showOpacityInput(opacity, (value) =>
          this.changeLayerOpacity(layerId, value),
        );
      });

      row.appendChild(opacity);
    }

    // Style button for regular layers, legend button for Background
    if (this.showStyleEditor) {
      if (layerId === "Background") {
        const legendButton = this.createBackgroundLegendButton();
        row.appendChild(legendButton);
      } else {
        const styleButton = this.createStyleButton(layerId);
        if (styleButton) {
          row.appendChild(styleButton);
        }
      }
    }

    item.appendChild(row);
    if (this.showLayerSymbol) this.applyLayerCategories(item, layerId, displayName);

    // Add context menu event listener (skip for Background layer)
    if (this.enableContextMenu && layerId !== "Background") {
      row.addEventListener("contextmenu", (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.showContextMenu(layerId, e.clientX, e.clientY);
      });
    }

    container.appendChild(item);
  }

  /** Refresh changed category legends without rebuilding rows or style editors. */
  private refreshLayerCategories(): void {
    if (!this.showLayerSymbol) return;
    this.panel
      .querySelectorAll<HTMLElement>(".layer-control-item[data-layer-id]")
      .forEach((item) => {
        const layerId = item.dataset.layerId!;
        const layer = this.map.getLayer(layerId);
        if (!layer || layerId === "Background" || this.state.layerStates[layerId]?.isCustomLayer) return;
        const result = getLayerColorCategories(this.map, layerId, layer.type);
        const signature = result ? JSON.stringify(result) : "";
        if (signature === (item.dataset.categorySignature ?? "")) return;
        const name = item.querySelector<HTMLElement>(":scope > .layer-control-row > .layer-control-name");
        this.applyLayerCategories(item, layerId, name?.textContent ?? layerId);
      });
  }

  /** Apply categories in place without disturbing the row or its style editor. */
  private applyLayerCategories(
    item: HTMLElement,
    layerId: string,
    displayName: string,
  ): void {
    item.querySelector(":scope > .layer-control-categories")?.remove();
    item.classList.remove("categories-expanded");
    const row = item.querySelector<HTMLElement>(":scope > .layer-control-row");
    row?.querySelector(".layer-control-categories-toggle")?.remove();
    const symbol = row?.querySelector<HTMLElement>(":scope > .layer-control-symbol");
    if (!row || !symbol || layerId === "Background" || this.state.layerStates[layerId]?.isCustomLayer) return;
    const layer = this.map.getLayer(layerId);
    if (!layer) return;
    const layerType = layer.type;
    const result = getLayerColorCategories(this.map, layerId, layerType);
    item.dataset.categorySignature = result ? JSON.stringify(result) : "";
    if (!result) {
      if (symbol.dataset.categorized === "true") {
        symbol.innerHTML = createLayerSymbolSVG(
          layerType,
          getLayerColor(this.map, layerId, layerType),
          getLayerSymbolStyle(this.map, layerId, layerType),
        );
        symbol.title = this.labels.layerType(layerType);
        delete symbol.dataset.categorized;
        if (layerType === "fill") symbol.dataset.previewLayerId = layerId;
      }
      return;
    }

    symbol.innerHTML = createCategorizedSymbolSVG(16);
    symbol.dataset.categorized = "true";
    delete symbol.dataset.previewLayerId;
    symbol.title = this.labels.categorizedBy(
      result.property,
      result.categories.length,
    );

    const toggle = document.createElement("button");
    toggle.type = "button";
    toggle.className = "layer-control-categories-toggle";
    toggle.innerHTML = `<svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
      <path d="M6 4l4 4-4 4z"/>
    </svg>`;
    row.querySelector(":scope > .layer-control-name")?.after(toggle);

    const container = document.createElement("div");
    container.className = "layer-control-categories";
    for (const category of result.categories) {
      const entry = document.createElement("div");
      entry.className = "layer-control-category";
      const swatch = document.createElement("span");
      swatch.className = "layer-control-category-symbol";
      swatch.innerHTML = createLayerSymbolSVG(layerType, category.color, { size: 14 });
      const label = document.createElement("span");
      label.className = "layer-control-category-label";
      label.textContent = category.label;
      label.title = category.title;
      entry.append(swatch, label);
      container.appendChild(entry);
    }
    row.after(container);

    const setExpanded = (expanded: boolean): void => {
      item.classList.toggle("categories-expanded", expanded);
      container.hidden = !expanded;
      toggle.setAttribute("aria-expanded", String(expanded));
      toggle.title = expanded
        ? this.labels.hideCategories
        : this.labels.showCategories;
      toggle.setAttribute(
        "aria-label",
        expanded
          ? this.labels.hideCategoriesAriaLabel(displayName)
          : this.labels.showCategoriesAriaLabel(displayName),
      );
    };
    setExpanded(this.state.expandedCategoryLayers.has(layerId));
    toggle.addEventListener("click", (event) => {
      event.stopPropagation();
      const expanded = !this.state.expandedCategoryLayers.has(layerId);
      if (expanded) this.state.expandedCategoryLayers.add(layerId);
      else this.state.expandedCategoryLayers.delete(layerId);
      setExpanded(expanded);
    });
  }

  /**
   * Create a symbol element for a layer
   * @param layerId The layer ID
   * @returns The symbol HTML element, or null if layer not found
   */
  private createLayerSymbol(layerId: string): HTMLElement | null {
    // Check if it's a custom layer first
    const layerState = this.state.layerStates[layerId];
    if (layerState?.isCustomLayer) {
      const symbolType = layerState.customLayerType || "custom-raster";
      // Use a default color for custom layers
      const color = "#4a90d9";
      const svgMarkup = createLayerSymbolSVG(symbolType, color);

      const symbolContainer = document.createElement("span");
      symbolContainer.className = "layer-control-symbol";
      symbolContainer.innerHTML = svgMarkup;
      symbolContainer.title = this.labels.layerType(symbolType);

      return symbolContainer;
    }

    // Fall back to MapLibre layer
    const layer = this.map.getLayer(layerId);
    if (!layer) return null;

    const layerType = layer.type;
    const color = getLayerColor(this.map, layerId, layerType);
    const symbolStyle = getLayerSymbolStyle(this.map, layerId, layerType);
    const svgMarkup = createLayerSymbolSVG(layerType, color, symbolStyle);

    const symbolContainer = document.createElement("span");
    symbolContainer.className = "layer-control-symbol";
    symbolContainer.innerHTML = svgMarkup;
    symbolContainer.title = this.labels.layerType(layerType);
    if (layerType === "fill") symbolContainer.dataset.previewLayerId = layerId;

    return symbolContainer;
  }

  /**
   * Create a symbol element for a background layer
   * @param layer The layer specification
   * @returns The symbol HTML element
   */
  private createBackgroundLayerSymbol(layer: LayerSpecification): HTMLElement {
    const color = getLayerColorFromSpec(layer);
    const symbolStyle = getLayerSymbolStyle(this.map, layer.id, layer.type);
    const svgMarkup = createLayerSymbolSVG(layer.type, color, {
      ...symbolStyle,
      size: 14,
    });

    const symbolContainer = document.createElement("span");
    symbolContainer.className = "background-legend-layer-symbol";
    symbolContainer.innerHTML = svgMarkup;
    symbolContainer.title = this.labels.layerType(layer.type);
    if (layer.type === "fill") symbolContainer.dataset.previewLayerId = layer.id;

    return symbolContainer;
  }

  /** Refresh pattern images and SDF tint after paint, sprite, or image changes. */
  private updateFillSymbols(): void {
    this.panel.querySelectorAll<HTMLElement>("[data-preview-layer-id]").forEach((symbol) => {
      const layerId = symbol.dataset.previewLayerId!;
      if (!this.map.getLayer(layerId)) return;
      symbol.innerHTML = createLayerSymbolSVG(
        "fill",
        getLayerColor(this.map, layerId, "fill"),
        {
          ...getLayerSymbolStyle(this.map, layerId, "fill"),
          size: symbol.classList.contains("background-legend-layer-symbol") ? 14 : 16,
        },
      );
    });
  }

  /**
   * Create a symbol element for the Background layer group
   * Shows a stacked layers icon to represent multiple background layers
   * @returns The symbol HTML element
   */
  private createBackgroundGroupSymbol(): HTMLElement {
    const svgMarkup = createBackgroundGroupSymbolSVG(16);

    const symbolContainer = document.createElement("span");
    symbolContainer.className = "layer-control-symbol";
    symbolContainer.innerHTML = svgMarkup;
    symbolContainer.title = this.labels.backgroundSymbol;

    return symbolContainer;
  }

  /**
   * Toggle layer visibility
   */
  private toggleLayerVisibility(layerId: string, visible: boolean): void {
    // Handle Background layer group
    if (layerId === "Background") {
      this.toggleBackgroundVisibility(visible);
      return;
    }

    // Set flag to prevent checkForNewLayers from running during visibility change
    this.state.isStyleOperationInProgress = true;

    // Update local state
    if (this.state.layerStates[layerId]) {
      this.state.layerStates[layerId].visible = visible;
    }

    // Try custom layer registry first
    if (this.customLayerRegistry?.setVisibility(layerId, visible)) {
      // Clear flag after a delay for custom layers
      setTimeout(() => {
        this.state.isStyleOperationInProgress = false;
      }, 200);
      return;
    }

    // Fallback to native MapLibre layer
    this.map.setLayoutProperty(
      layerId,
      "visibility",
      visible ? "visible" : "none",
    );

    // Clear flag after styledata events have settled
    setTimeout(() => {
      this.state.isStyleOperationInProgress = false;
    }, 200);
  }

  /**
   * Show a small popup that lets the user type an exact opacity percentage
   * (0-100). Triggered by double-clicking an opacity slider.
   *
   * @param slider The opacity range input being edited
   * @param applyOpacity Called with the chosen opacity (0-1) when the user confirms
   */
  private showOpacityInput(
    slider: HTMLInputElement,
    applyOpacity: (opacity: number) => void,
  ): void {
    // Close any existing opacity popup first
    this.hideOpacityInput();

    const popup = document.createElement("div");
    popup.className = "layer-control-opacity-input";

    const label = document.createElement("span");
    label.className = "layer-control-opacity-input-label";
    label.textContent = this.labels.opacity;

    const field = document.createElement("div");
    field.className = "layer-control-opacity-input-field";

    const input = document.createElement("input");
    input.type = "number";
    input.min = "0";
    input.max = "100";
    input.step = "1";
    input.value = String(Math.round(parseFloat(slider.value) * 100));

    const suffix = document.createElement("span");
    suffix.className = "layer-control-opacity-input-suffix";
    suffix.textContent = "%";

    field.appendChild(input);
    field.appendChild(suffix);
    popup.appendChild(label);
    popup.appendChild(field);

    // Prevent clicks inside the popup from collapsing the panel
    popup.addEventListener("click", (event) => event.stopPropagation());
    popup.addEventListener("pointerdown", (event) => event.stopPropagation());

    let settled = false;
    const apply = () => {
      if (settled) return;
      settled = true;
      const pct = clamp(Math.round(parseFloat(input.value)), 0, 100);
      if (!Number.isNaN(pct)) {
        const opacity = pct / 100;
        slider.value = String(opacity);
        slider.title = this.labels.opacityTitle(pct);
        applyOpacity(opacity);
      }
      this.hideOpacityInput();
    };
    const cancel = () => {
      if (settled) return;
      settled = true;
      this.hideOpacityInput();
    };

    input.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        apply();
        slider.focus();
      } else if (event.key === "Escape") {
        event.preventDefault();
        cancel();
        slider.focus();
      }
    });
    input.addEventListener("blur", apply);

    this.mapContainer.appendChild(popup);
    this.opacityInputEl = popup;

    // Position the popup near the slider, relative to the map container
    const sliderRect = slider.getBoundingClientRect();
    const mapRect = this.mapContainer.getBoundingClientRect();
    const popupRect = popup.getBoundingClientRect();

    let left = sliderRect.left - mapRect.left;
    let top = sliderRect.bottom - mapRect.top + 4;

    // Keep the popup within the map bounds
    if (left + popupRect.width > mapRect.width) {
      left = Math.max(0, mapRect.width - popupRect.width - 5);
    }
    if (top + popupRect.height > mapRect.height) {
      top = sliderRect.top - mapRect.top - popupRect.height - 4;
    }

    popup.style.left = `${Math.max(0, left)}px`;
    popup.style.top = `${Math.max(0, top)}px`;

    input.focus();
    input.select();
  }

  /**
   * Remove the exact-opacity input popup if it is open.
   */
  private hideOpacityInput(): void {
    if (this.opacityInputEl) {
      this.opacityInputEl.remove();
      this.opacityInputEl = null;
    }
  }

  /**
   * Change layer opacity
   */
  private changeLayerOpacity(layerId: string, opacity: number): void {
    // Handle Background layer group
    if (layerId === "Background") {
      this.changeBackgroundOpacity(opacity);
      return;
    }

    // Set flag to prevent checkForNewLayers from running during opacity change
    this.state.isStyleOperationInProgress = true;

    // Update local state
    if (this.state.layerStates[layerId]) {
      this.state.layerStates[layerId].opacity = opacity;
    }

    // Try custom layer registry first
    if (this.customLayerRegistry?.setOpacity(layerId, opacity)) {
      // Clear flag after a delay for custom layers
      setTimeout(() => {
        this.state.isStyleOperationInProgress = false;
      }, 200);
      return;
    }

    // Fallback to native MapLibre layer
    const layerType = getLayerType(this.map, layerId);
    if (layerType) {
      setLayerOpacity(this.map, layerId, layerType, opacity);
    }

    // Clear flag after styledata events have settled
    setTimeout(() => {
      this.state.isStyleOperationInProgress = false;
    }, 200);
  }

  /**
   * Get the opacity property an adapter owns for a native map layer: the layer
   * type's primary opacity property, when an adapter reports state for the
   * layer. Such a layer's paint value is its own opacity combined with the
   * adapter's folder opacity, so it must be written and read through the
   * adapter. Returns null for other layers, including custom layers and
   * layers with native sub-layer groups.
   * @param layerId The layer ID
   */
  private getAdapterOwnedOpacityProperty(layerId: string): string | null {
    if (
      this.state.layerStates[layerId]?.isCustomLayer ||
      this.nativeLayerGroups.has(layerId) ||
      !this.customLayerRegistry?.getLayerState(layerId)
    ) {
      return null;
    }
    const layer = this.map.getLayer(layerId);
    if (!layer) return null;
    const property = getOpacityProperty(layer.type);
    return Array.isArray(property) ? property[0] : property;
  }

  /**
   * Get the value a style editor control shows for a paint property: the
   * adapter's own opacity for an adapter-owned opacity property, otherwise the
   * map's paint value.
   * @param layerId The layer ID
   * @param property The paint property
   */
  private getStyleValue(
    layerId: string,
    property: keyof AllPaintProperties,
  ): unknown {
    if (this.getAdapterOwnedOpacityProperty(layerId) === property) {
      return this.customLayerRegistry?.getLayerState(layerId)?.opacity;
    }
    return this.map.getPaintProperty(layerId, property);
  }

  /**
   * Check if a layer is a user-added layer (vs basemap layer)
   * Used primarily for the background legend to determine which layers are background
   */
  private isUserAddedLayer(layerId: string): boolean {
    // If this layer is in our state (and not Background), it's user-added
    if (
      this.state.layerStates[layerId] !== undefined &&
      layerId !== "Background"
    ) {
      return true;
    }

    // If we know the basemap layer IDs (option or basemapStyleUrl), check if the layer is NOT in the basemap
    if (this.hasBasemapLayerIds()) {
      return !this.basemapLayerIds!.has(layerId);
    }

    // For layers not in our state, check if the layer was added after control initialization
    // or uses a user-added source
    if (this.initialLayerIds !== null && !this.initialLayerIds.has(layerId)) {
      // Layer was added after control - it's user-added
      return true;
    }

    // Check source-based heuristics
    const layer = this.map.getLayer(layerId);
    if (layer) {
      const sourceId = (layer as any).source;
      if (sourceId) {
        const userAddedSourceIds = this.detectUserAddedSources();
        return userAddedSourceIds.has(sourceId);
      }
    }

    return false;
  }

  /**
   * Toggle visibility for all background layers (basemap layers)
   */
  private toggleBackgroundVisibility(visible: boolean): void {
    // Update local state
    if (this.state.layerStates["Background"]) {
      this.state.layerStates["Background"].visible = visible;
    }

    // Apply to all basemap layers (layers not in layerStates)
    const styleLayers = this.map.getStyle().layers || [];
    styleLayers.forEach((layer) => {
      if (!this.isUserAddedLayer(layer.id)) {
        // Update visibility cache
        this.state.backgroundLayerVisibility.set(layer.id, visible);
        this.map.setLayoutProperty(
          layer.id,
          "visibility",
          visible ? "visible" : "none",
        );
      }
    });

    // Update legend panel checkboxes if open
    if (this.state.backgroundLegendOpen) {
      const legendPanel = this.panel.querySelector(
        ".layer-control-background-legend",
      );
      if (legendPanel) {
        const checkboxes = legendPanel.querySelectorAll(
          ".background-legend-checkbox",
        ) as NodeListOf<HTMLInputElement>;
        checkboxes.forEach((checkbox) => {
          checkbox.checked = visible;
        });
      }
    }

    // Notify consumers so external basemap UI can mirror the new state.
    this.onBackgroundVisibilityChange?.(visible);
  }

  /**
   * Change opacity for all background layers (basemap layers)
   */
  private changeBackgroundOpacity(opacity: number): void {
    // Update local state
    if (this.state.layerStates["Background"]) {
      this.state.layerStates["Background"].opacity = opacity;
    }

    // Apply to all basemap layers (layers not in layerStates)
    const styleLayers = this.map.getStyle().layers || [];
    styleLayers.forEach((styleLayer) => {
      if (!this.isUserAddedLayer(styleLayer.id)) {
        const layerType = getLayerType(this.map, styleLayer.id);
        if (layerType) {
          setLayerOpacity(this.map, styleLayer.id, layerType, opacity);
        }
      }
    });

    // Notify consumers so external basemap UI can mirror the new opacity.
    this.onBackgroundOpacityChange?.(opacity);
  }

  // ===== Background Legend Methods =====

  /**
   * Create legend button for Background layer
   */
  private createBackgroundLegendButton(): HTMLButtonElement {
    const button = document.createElement("button");
    button.className =
      "layer-control-style-button layer-control-background-legend-button";
    button.innerHTML = "&#9881;"; // Gear icon (same as style button)
    button.title = this.labels.backgroundDetails;
    button.setAttribute("aria-label", this.labels.backgroundDetailsAriaLabel);
    button.setAttribute(
      "aria-expanded",
      String(this.state.backgroundLegendOpen),
    );

    button.addEventListener("click", (e) => {
      e.stopPropagation();
      this.toggleBackgroundLegend();
    });

    return button;
  }

  /**
   * Toggle background legend panel visibility
   */
  private toggleBackgroundLegend(): void {
    if (this.state.backgroundLegendOpen) {
      this.closeBackgroundLegend();
    } else {
      this.openBackgroundLegend();
    }
  }

  /**
   * Open background legend panel
   */
  private openBackgroundLegend(): void {
    // Close any open style editor first
    if (this.state.activeStyleEditor) {
      this.closeStyleEditor(this.state.activeStyleEditor);
    }

    const itemEl = this.panel.querySelector('[data-layer-id="Background"]');
    if (!itemEl) return;

    // Check if panel already exists
    let legendPanel = itemEl.querySelector(".layer-control-background-legend");
    if (legendPanel) {
      // Refresh the list
      const layerList = legendPanel.querySelector(
        ".background-legend-layer-list",
      );
      if (layerList) {
        this.populateBackgroundLayerList(layerList as HTMLElement);
      }
    } else {
      // Create new panel
      legendPanel = this.createBackgroundLegendPanel();
      itemEl.appendChild(legendPanel);
    }

    this.state.backgroundLegendOpen = true;

    // Update button aria state
    const button = itemEl.querySelector(
      ".layer-control-background-legend-button",
    );
    if (button) {
      button.setAttribute("aria-expanded", "true");
      button.classList.add("active");
    }

    // Scroll into view
    setTimeout(() => {
      legendPanel?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }, 50);
  }

  /**
   * Close background legend panel
   */
  private closeBackgroundLegend(): void {
    const itemEl = this.panel.querySelector('[data-layer-id="Background"]');
    if (!itemEl) return;

    const legendPanel = itemEl.querySelector(
      ".layer-control-background-legend",
    );
    if (legendPanel) {
      legendPanel.remove();
    }

    this.state.backgroundLegendOpen = false;

    // Update button aria state
    const button = itemEl.querySelector(
      ".layer-control-background-legend-button",
    );
    if (button) {
      button.setAttribute("aria-expanded", "false");
      button.classList.remove("active");
    }
  }

  /**
   * Create the background legend panel with individual layer controls
   */
  private createBackgroundLegendPanel(): HTMLDivElement {
    const panel = document.createElement("div");
    panel.className = "layer-control-background-legend";

    // Header
    const header = document.createElement("div");
    header.className = "background-legend-header";

    const title = document.createElement("span");
    title.className = "background-legend-title";
    title.textContent = this.labels.backgroundPanelTitle;

    const closeBtn = document.createElement("button");
    closeBtn.className = "background-legend-close";
    closeBtn.innerHTML = "&times;";
    closeBtn.title = this.labels.close;
    closeBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      this.closeBackgroundLegend();
    });

    header.appendChild(title);
    header.appendChild(closeBtn);

    // Quick actions row
    const actionsRow = document.createElement("div");
    actionsRow.className = "background-legend-actions";

    const showAllBtn = document.createElement("button");
    showAllBtn.className = "background-legend-action-btn";
    showAllBtn.textContent = this.labels.showAll;
    showAllBtn.addEventListener("click", () =>
      this.setAllBackgroundLayersVisibility(true),
    );

    const hideAllBtn = document.createElement("button");
    hideAllBtn.className = "background-legend-action-btn";
    hideAllBtn.textContent = this.labels.hideAll;
    hideAllBtn.addEventListener("click", () =>
      this.setAllBackgroundLayersVisibility(false),
    );

    actionsRow.appendChild(showAllBtn);
    actionsRow.appendChild(hideAllBtn);

    // Filter row - "Only rendered" checkbox
    const filterRow = document.createElement("div");
    filterRow.className = "background-legend-filter";

    const filterCheckbox = document.createElement("input");
    filterCheckbox.type = "checkbox";
    filterCheckbox.className = "background-legend-filter-checkbox";
    filterCheckbox.id = "background-legend-only-rendered";
    filterCheckbox.checked = this.state.onlyRenderedFilter;
    filterCheckbox.addEventListener("change", () => {
      this.state.onlyRenderedFilter = filterCheckbox.checked;
      const layerList = panel.querySelector(".background-legend-layer-list");
      if (layerList) {
        this.populateBackgroundLayerList(layerList as HTMLElement);
      }
    });

    const filterLabel = document.createElement("label");
    filterLabel.className = "background-legend-filter-label";
    filterLabel.htmlFor = "background-legend-only-rendered";
    filterLabel.textContent = this.labels.onlyRendered;

    filterRow.appendChild(filterCheckbox);
    filterRow.appendChild(filterLabel);

    // Layer list container (scrollable)
    const layerList = document.createElement("div");
    layerList.className = "background-legend-layer-list";

    // Populate with background layers
    this.populateBackgroundLayerList(layerList);

    panel.appendChild(header);
    panel.appendChild(actionsRow);
    panel.appendChild(filterRow);
    panel.appendChild(layerList);

    // Saved configurations (presets) row
    if (this.enableBackgroundPresets) {
      panel.appendChild(this.createBackgroundPresetsRow());
    }

    return panel;
  }

  /**
   * Build the "Saved configurations" controls: a dropdown of saved presets with
   * Apply/Delete actions, plus a name field and Save button to capture the
   * current basemap element visibility as a reusable, persisted preset.
   */
  private createBackgroundPresetsRow(): HTMLElement {
    const section = document.createElement("div");
    section.className = "background-legend-presets";

    const label = document.createElement("div");
    label.className = "background-legend-presets-label";
    label.textContent = this.labels.savedConfigurations;
    section.appendChild(label);

    // Row 1: preset selector + apply/delete
    const selectRow = document.createElement("div");
    selectRow.className = "background-legend-presets-row";

    const select = document.createElement("select");
    select.className = "background-legend-presets-select";
    select.title = this.labels.savedConfigurations;

    const applyBtn = document.createElement("button");
    applyBtn.className = "background-legend-action-btn";
    applyBtn.textContent = this.labels.apply;
    applyBtn.title = this.labels.applyTitle;

    const deleteBtn = document.createElement("button");
    deleteBtn.className = "background-legend-action-btn";
    deleteBtn.textContent = this.labels.delete;
    deleteBtn.title = this.labels.deleteTitle;

    const refreshSelect = (selected?: string) => {
      const presets = this.getBackgroundPresets();
      const names = Object.keys(presets).sort((a, b) =>
        a.localeCompare(b, undefined, { sensitivity: "base" }),
      );
      select.innerHTML = "";

      const placeholder = document.createElement("option");
      placeholder.value = "";
      placeholder.textContent = names.length
        ? this.labels.selectConfiguration
        : this.labels.noSavedConfigurations;
      placeholder.disabled = names.length > 0;
      select.appendChild(placeholder);

      names.forEach((name) => {
        const option = document.createElement("option");
        option.value = name;
        option.textContent = name;
        select.appendChild(option);
      });

      select.value = selected && names.includes(selected) ? selected : "";
      const hasSelection = select.value !== "";
      applyBtn.disabled = !hasSelection;
      deleteBtn.disabled = !hasSelection;
    };

    select.addEventListener("change", () => {
      const hasSelection = select.value !== "";
      applyBtn.disabled = !hasSelection;
      deleteBtn.disabled = !hasSelection;
    });

    applyBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      if (select.value) this.applyBackgroundPreset(select.value);
    });

    deleteBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      if (select.value) {
        this.deleteBackgroundPreset(select.value);
        refreshSelect();
      }
    });

    selectRow.appendChild(select);
    selectRow.appendChild(applyBtn);
    selectRow.appendChild(deleteBtn);

    // Row 2: name input + save
    const saveRow = document.createElement("div");
    saveRow.className = "background-legend-presets-row";

    const nameInput = document.createElement("input");
    nameInput.type = "text";
    nameInput.className = "background-legend-presets-input";
    nameInput.placeholder = this.labels.configurationNamePlaceholder;
    nameInput.maxLength = 60;

    const saveBtn = document.createElement("button");
    saveBtn.className = "background-legend-action-btn";
    saveBtn.textContent = this.labels.save;
    saveBtn.title = this.labels.saveTitle;

    const commitSave = () => {
      const name = nameInput.value.trim();
      if (!name) return;
      this.saveBackgroundPreset(name);
      nameInput.value = "";
      refreshSelect(name);
    };

    saveBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      commitSave();
    });
    nameInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        commitSave();
      }
    });

    saveRow.appendChild(nameInput);
    saveRow.appendChild(saveBtn);

    section.appendChild(selectRow);
    section.appendChild(saveRow);

    refreshSelect();

    return section;
  }

  /**
   * Check if a layer is currently rendered in the map viewport
   */
  private isLayerRendered(layerId: string): boolean {
    try {
      const layer = this.map.getLayer(layerId);
      if (!layer) return false;

      // Check if layer is visible first
      const visibility = this.map.getLayoutProperty(layerId, "visibility");
      if (visibility === "none") return false;

      // For raster layers, check if tiles are loaded
      if (layer.type === "raster" || layer.type === "hillshade") {
        // Raster layers are considered rendered if visible
        return true;
      }

      // For background layers (solid color), they're always rendered if visible
      if (layer.type === "background") {
        return true;
      }

      // For vector layers, use queryRenderedFeatures to check if any features are visible
      const features = this.map.queryRenderedFeatures({ layers: [layerId] });
      return features.length > 0;
    } catch (error) {
      // If query fails, assume layer is rendered if we can see it
      return true;
    }
  }

  /**
   * Populate the background layer list with individual layers
   */
  private populateBackgroundLayerList(container: HTMLElement): void {
    container.innerHTML = ""; // Clear existing

    const styleLayers = this.map.getStyle().layers || [];

    styleLayers.forEach((layer) => {
      if (!this.isUserAddedLayer(layer.id)) {
        // Skip drawn layers if excludeDrawnLayers is enabled
        if (this.excludeDrawnLayers && this.isDrawnLayer(layer.id)) {
          return;
        }

        // Skip layers matching user-defined exclusion patterns
        if (this.isExcludedByPattern(layer.id)) {
          return;
        }

        // If "Only rendered" filter is enabled, skip layers that aren't rendered
        if (this.state.onlyRenderedFilter && !this.isLayerRendered(layer.id)) {
          return;
        }

        // This is a background layer
        const layerRow = document.createElement("div");
        layerRow.className = "background-legend-layer-row";
        layerRow.setAttribute("data-background-layer-id", layer.id);

        // Checkbox
        const checkbox = document.createElement("input");
        checkbox.type = "checkbox";
        checkbox.className = "background-legend-checkbox";

        // Get visibility from map or cache
        const visibility = this.map.getLayoutProperty(layer.id, "visibility");
        const isVisible = visibility !== "none";
        checkbox.checked = isVisible;

        // Update cache
        this.state.backgroundLayerVisibility.set(layer.id, isVisible);

        checkbox.addEventListener("change", () => {
          this.toggleIndividualBackgroundLayer(layer.id, checkbox.checked);
        });

        // Layer name
        const name = document.createElement("span");
        name.className = "background-legend-layer-name";
        name.textContent = this.generateFriendlyName(layer.id);
        name.title = layer.id; // Show full ID on hover

        // Layer type indicator
        const typeIndicator = document.createElement("span");
        typeIndicator.className = "background-legend-layer-type";
        typeIndicator.textContent =
          this.labels.layerTypeBadges[layer.type] ?? layer.type;

        layerRow.appendChild(checkbox);

        // Add layer symbol (if enabled)
        if (this.showLayerSymbol) {
          const symbol = this.createBackgroundLayerSymbol(layer);
          if (symbol) {
            layerRow.appendChild(symbol);
          }
        }

        layerRow.appendChild(name);
        layerRow.appendChild(typeIndicator);
        container.appendChild(layerRow);
      }
    });

    // Show message if no background layers
    if (container.children.length === 0) {
      const emptyMsg = document.createElement("p");
      emptyMsg.className = "background-legend-empty";
      emptyMsg.textContent = this.state.onlyRenderedFilter
        ? this.labels.noRenderedLayers
        : this.labels.noBackgroundLayers;
      container.appendChild(emptyMsg);
    }
  }

  /**
   * Toggle visibility of an individual background layer
   */
  private toggleIndividualBackgroundLayer(
    layerId: string,
    visible: boolean,
  ): void {
    // Update visibility cache
    this.state.backgroundLayerVisibility.set(layerId, visible);

    // Apply to map
    this.map.setLayoutProperty(
      layerId,
      "visibility",
      visible ? "visible" : "none",
    );

    // Update the main Background checkbox state
    this.updateBackgroundCheckboxState();
  }

  /**
   * Set visibility for all background layers
   */
  private setAllBackgroundLayersVisibility(visible: boolean): void {
    this.getControllableBackgroundLayerIds().forEach((layerId) => {
      this.state.backgroundLayerVisibility.set(layerId, visible);
      this.map.setLayoutProperty(
        layerId,
        "visibility",
        visible ? "visible" : "none",
      );
    });

    // Update checkboxes in the legend panel
    const legendPanel = this.panel.querySelector(
      ".layer-control-background-legend",
    );
    if (legendPanel) {
      const checkboxes = legendPanel.querySelectorAll(
        ".background-legend-checkbox",
      ) as NodeListOf<HTMLInputElement>;
      checkboxes.forEach((checkbox) => {
        checkbox.checked = visible;
      });
    }

    // Update main Background checkbox
    this.updateBackgroundCheckboxState();
  }

  /**
   * Update the main Background checkbox based on individual layer states
   */
  private updateBackgroundCheckboxState(): void {
    let anyVisible = false;
    let allVisible = true;

    this.getControllableBackgroundLayerIds().forEach((layerId) => {
      const visible = this.state.backgroundLayerVisibility.get(layerId);
      if (visible === true) anyVisible = true;
      if (visible === false) allVisible = false;
    });

    // Update main checkbox
    const backgroundItem = this.panel.querySelector(
      '[data-layer-id="Background"]',
    );
    if (backgroundItem) {
      const checkbox = backgroundItem.querySelector(
        ".layer-control-checkbox",
      ) as HTMLInputElement;
      if (checkbox) {
        checkbox.checked = anyVisible;
        checkbox.indeterminate = anyVisible && !allVisible;
      }
    }

    // Update layerState
    if (this.state.layerStates["Background"]) {
      this.state.layerStates["Background"].visible = anyVisible;
    }
  }

  /**
   * Return the IDs of the background (basemap) style layers the control can
   * toggle, honoring the drawn-layer and user-defined exclusion filters but not
   * the transient "only rendered" view filter.
   */
  private getControllableBackgroundLayerIds(): string[] {
    const styleLayers = this.map.getStyle().layers || [];
    return styleLayers
      .filter((layer) => {
        if (this.isUserAddedLayer(layer.id)) return false;
        if (this.excludeDrawnLayers && this.isDrawnLayer(layer.id))
          return false;
        if (this.isExcludedByPattern(layer.id)) return false;
        return true;
      })
      .map((layer) => layer.id);
  }

  /**
   * Get the current visibility of every controllable background (basemap) layer.
   *
   * @returns A map of style-layer ID to whether it is currently visible.
   */
  getBackgroundLayerVisibility(): BackgroundLayerVisibility {
    const visibility: BackgroundLayerVisibility = {};
    for (const layerId of this.getControllableBackgroundLayerIds()) {
      const value = this.map.getLayoutProperty(layerId, "visibility");
      visibility[layerId] = value !== "none";
    }
    return visibility;
  }

  /**
   * Apply a saved background-layer visibility configuration to the map. Only
   * layers that currently exist in the style are affected, so a configuration
   * captured on one basemap degrades gracefully when applied to another.
   *
   * @param visibility - Map of style-layer ID to desired visibility.
   */
  applyBackgroundLayerVisibility(visibility: BackgroundLayerVisibility): void {
    for (const [layerId, visible] of Object.entries(visibility)) {
      if (this.isUserAddedLayer(layerId)) continue;
      if (!this.map.getLayer(layerId)) continue;
      this.state.backgroundLayerVisibility.set(layerId, visible);
      this.map.setLayoutProperty(
        layerId,
        "visibility",
        visible ? "visible" : "none",
      );
    }

    // Refresh the open legend panel (if any) and the main Background checkbox.
    const legendPanel = this.panel.querySelector(
      ".background-legend-layer-list",
    );
    if (legendPanel) {
      this.populateBackgroundLayerList(legendPanel as HTMLElement);
    }
    this.updateBackgroundCheckboxState();
  }

  /**
   * Read all saved background-layer presets from localStorage. Returns an empty
   * object when storage is unavailable or the stored value is malformed.
   */
  getBackgroundPresets(): BackgroundPresets {
    try {
      const raw =
        typeof localStorage !== "undefined"
          ? localStorage.getItem(this.backgroundPresetStorageKey)
          : null;
      if (!raw) return {};
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        return {};
      }
      // Keep only safe, own keys mapping to plain objects, so a hand-crafted
      // storage value cannot smuggle in dangerous keys (e.g. `__proto__`).
      const presets: BackgroundPresets = {};
      for (const [name, value] of Object.entries(parsed)) {
        if (this.isUnsafePresetKey(name)) continue;
        if (value && typeof value === "object" && !Array.isArray(value)) {
          presets[name] = value as BackgroundLayerVisibility;
        }
      }
      return presets;
    } catch {
      return {};
    }
  }

  /**
   * Reject preset names that, used as object keys, could pollute the prototype
   * chain or otherwise alias built-in object members.
   */
  private isUnsafePresetKey(name: string): boolean {
    return (
      name === "__proto__" || name === "constructor" || name === "prototype"
    );
  }

  /**
   * Persist the full preset map to localStorage and notify listeners.
   */
  private writeBackgroundPresets(presets: BackgroundPresets): void {
    try {
      if (typeof localStorage !== "undefined") {
        localStorage.setItem(
          this.backgroundPresetStorageKey,
          JSON.stringify(presets),
        );
      }
    } catch {
      // Storage may be unavailable (private mode, quota); presets stay in-memory
      // for this session via the UI but cannot be persisted.
    }
    this.onBackgroundPresetsChange?.(presets);
  }

  /**
   * Save the current background-layer visibility as a named preset. Reusing an
   * existing name overwrites that preset.
   *
   * @param name - Preset name; whitespace is trimmed. Empty names are ignored.
   * @returns The updated preset map.
   */
  saveBackgroundPreset(name: string): BackgroundPresets {
    const trimmed = name.trim();
    const presets = this.getBackgroundPresets();
    if (!trimmed || this.isUnsafePresetKey(trimmed)) return presets;
    presets[trimmed] = this.getBackgroundLayerVisibility();
    this.writeBackgroundPresets(presets);
    return presets;
  }

  /**
   * Apply a previously saved preset to the map.
   *
   * @param name - The preset name to apply.
   * @returns `true` if a preset with that name existed and was applied.
   */
  applyBackgroundPreset(name: string): boolean {
    const presets = this.getBackgroundPresets();
    if (!Object.prototype.hasOwnProperty.call(presets, name)) return false;
    this.applyBackgroundLayerVisibility(presets[name]);
    return true;
  }

  /**
   * Delete a saved preset.
   *
   * @param name - The preset name to remove.
   * @returns The updated preset map.
   */
  deleteBackgroundPreset(name: string): BackgroundPresets {
    const presets = this.getBackgroundPresets();
    if (Object.prototype.hasOwnProperty.call(presets, name)) {
      delete presets[name];
      this.writeBackgroundPresets(presets);
    }
    return presets;
  }

  /**
   * Create style button for a layer
   */
  private createStyleButton(layerId: string): HTMLButtonElement | null {
    // Don't create button for Background layer
    if (layerId === "Background") {
      return null;
    }

    const layerState = this.state.layerStates[layerId];
    const isCustomLayer = layerState?.isCustomLayer === true;

    const button = document.createElement("button");
    button.className = "layer-control-style-button";
    button.innerHTML = "&#9881;"; // Gear icon

    if (isCustomLayer) {
      // Custom layers don't support style editing - show info panel instead
      button.title = this.labels.layerInfoButton;
      button.setAttribute(
        "aria-label",
        this.labels.layerInfoAriaLabel(layerId),
      );
    } else {
      button.title = this.labels.editStyleButton;
      button.setAttribute(
        "aria-label",
        this.labels.editStyleAriaLabel(layerId),
      );
    }

    button.addEventListener("click", (e) => {
      e.stopPropagation();
      this.toggleStyleEditor(layerId);
    });

    return button;
  }

  /**
   * Toggle style editor for a layer
   */
  private toggleStyleEditor(layerId: string): void {
    // If this editor is already open, close it
    if (this.state.activeStyleEditor === layerId) {
      this.closeStyleEditor(layerId);
      return;
    }

    // Close any other open editor
    if (this.state.activeStyleEditor) {
      this.closeStyleEditor(this.state.activeStyleEditor);
    }

    // Open this editor
    this.openStyleEditor(layerId);
  }

  /**
   * Open style editor for a layer
   */
  private openStyleEditor(layerId: string): void {
    const itemEl = this.panel.querySelector(`[data-layer-id="${layerId}"]`);
    if (!itemEl) return;

    // Check if this is a custom layer
    const layerState = this.state.layerStates[layerId];
    if (layerState?.isCustomLayer) {
      // Check if the adapter provides native MapLibre layer IDs for style editing
      const nativeLayerIds =
        this.customLayerRegistry?.getNativeLayerIds(layerId);
      if (nativeLayerIds && nativeLayerIds.length > 0) {
        // Cache original styles for all native sublayers
        for (const nativeId of nativeLayerIds) {
          if (!this.state.originalStyles.has(nativeId)) {
            const nativeLayer = this.map.getLayer(nativeId);
            if (nativeLayer) {
              cacheOriginalLayerStyle(
                this.map,
                nativeId,
                this.state.originalStyles,
              );
            }
          }
        }

        // Create combined style editor for native sublayers
        const editor = this.createNativeSubLayerStyleEditor(
          layerId,
          nativeLayerIds,
        );
        if (editor) {
          itemEl.appendChild(editor);
          this.styleEditors.set(layerId, editor);
          this.state.activeStyleEditor = layerId;

          setTimeout(() => {
            editor.scrollIntoView({ behavior: "smooth", block: "nearest" });
          }, 50);
          return;
        }
      }

      // Fallback: show info message for custom layers without native sublayers
      const editor = this.createCustomLayerInfoPanel(layerId);
      itemEl.appendChild(editor);
      this.styleEditors.set(layerId, editor);
      this.state.activeStyleEditor = layerId;

      // Scroll into view
      setTimeout(() => {
        editor.scrollIntoView({ behavior: "smooth", block: "nearest" });
      }, 50);
      return;
    }

    // Cache original style if not already cached
    if (!this.state.originalStyles.has(layerId)) {
      const layer = this.map.getLayer(layerId);
      if (layer) {
        cacheOriginalLayerStyle(this.map, layerId, this.state.originalStyles);
      }
    }

    // Create style editor UI
    const editor = this.createStyleEditor(layerId);
    if (!editor) return;

    itemEl.appendChild(editor);
    this.styleEditors.set(layerId, editor);
    this.state.activeStyleEditor = layerId;

    // Scroll editor into view
    setTimeout(() => {
      editor.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }, 50);
  }

  /**
   * Create info panel for custom layers (style editing not supported)
   */
  private createCustomLayerInfoPanel(layerId: string): HTMLDivElement {
    const editor = document.createElement("div");
    editor.className = "layer-control-style-editor layer-control-custom-info";

    // Header
    const header = document.createElement("div");
    header.className = "style-editor-header";

    const title = document.createElement("span");
    title.className = "style-editor-title";
    title.textContent = this.labels.layerInfoTitle;

    const closeBtn = document.createElement("button");
    closeBtn.className = "style-editor-close";
    closeBtn.innerHTML = "&times;";
    closeBtn.title = this.labels.close;
    closeBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      this.closeStyleEditor(layerId);
    });

    header.appendChild(title);
    header.appendChild(closeBtn);

    // Info content
    const content = document.createElement("div");
    content.className = "style-editor-controls";

    const infoText = document.createElement("p");
    infoText.className = "layer-control-custom-info-text";
    infoText.textContent = this.labels.customLayerInfo;

    content.appendChild(infoText);

    // Action buttons
    const actions = document.createElement("div");
    actions.className = "style-editor-actions";

    const removeBtn = document.createElement("button");
    removeBtn.className = "style-editor-button style-editor-button-remove";
    removeBtn.textContent = this.labels.removeLayer;
    removeBtn.title = this.labels.removeLayerTitle;
    removeBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      this.showRemoveConfirmation(editor, () => {
        this.closeStyleEditor(layerId);
        this.removeLayer(layerId);
      });
    });

    const closeActionBtn = document.createElement("button");
    closeActionBtn.className = "style-editor-button style-editor-button-close";
    closeActionBtn.textContent = this.labels.close;
    closeActionBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      this.closeStyleEditor(layerId);
    });

    actions.appendChild(removeBtn);
    actions.appendChild(closeActionBtn);

    editor.appendChild(header);
    editor.appendChild(content);
    editor.appendChild(actions);

    return editor;
  }

  /**
   * Create a combined style editor for custom layers with native MapLibre sublayers.
   * Groups controls by sublayer type (fill, line, circle, etc.).
   */
  private createNativeSubLayerStyleEditor(
    layerId: string,
    nativeLayerIds: string[],
  ): HTMLDivElement | null {
    // Group native layers by type
    const layersByType = new Map<string, string[]>();
    for (const nativeId of nativeLayerIds) {
      const layer = this.map.getLayer(nativeId);
      if (layer) {
        const type = layer.type;
        if (!layersByType.has(type)) {
          layersByType.set(type, []);
        }
        layersByType.get(type)!.push(nativeId);
      }
    }

    if (layersByType.size === 0) return null;

    const editor = document.createElement("div");
    editor.className = "layer-control-style-editor";

    // Header
    const header = document.createElement("div");
    header.className = "style-editor-header";

    const title = document.createElement("span");
    title.className = "style-editor-title";
    title.textContent = this.labels.editStyleTitle;

    const closeBtn = document.createElement("button");
    closeBtn.className = "style-editor-close";
    closeBtn.innerHTML = "&times;";
    closeBtn.title = this.labels.close;
    closeBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      this.closeStyleEditor(layerId);
    });

    header.appendChild(title);
    header.appendChild(closeBtn);
    editor.appendChild(header);

    // Controls container
    const controls = document.createElement("div");
    controls.className = "style-editor-controls";

    // Type display names
    const typeLabels: Record<string, string> = this.labels.layerTypeNames;

    // Add controls for each layer type, using the first native layer of that type
    for (const [type, ids] of layersByType) {
      // Add section header if there are multiple types
      if (layersByType.size > 1) {
        const sectionHeader = document.createElement("div");
        sectionHeader.className = "style-editor-section-header";
        sectionHeader.textContent = typeLabels[type] || type;
        controls.appendChild(sectionHeader);
      }

      // Use the first layer of this type for controls
      // Changes will be applied to all layers of the same type
      const primaryId = ids[0];
      this.addStyleControlsForNativeGroup(controls, ids, primaryId, type);
    }

    // Action buttons
    const actions = document.createElement("div");
    actions.className = "style-editor-actions";

    const resetBtn = document.createElement("button");
    resetBtn.className = "style-editor-button style-editor-button-reset";
    resetBtn.textContent = this.labels.resetStyle;
    resetBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      // Reset all native sublayers
      for (const nativeId of nativeLayerIds) {
        restoreOriginalStyle(this.map, nativeId, this.state.originalStyles);
      }
      if (this.showAllStyleProperties) {
        this.clearUserAddedProperties(editor);
      }
      // Mirror the restored values to the host before the editor is rebuilt
      // (closeStyleEditor clears the active editor and group mappings).
      if (this.onLayerStyleChange) {
        editor.querySelectorAll("[data-property]").forEach((el) => {
          const control = el as HTMLElement;
          const property = control.dataset.property as keyof AllPaintProperties | undefined;
          const sourceId = control.dataset.layerId;
          if (!property || !sourceId) return;
          if (property === "fill-pattern") {
            this.notifyLayerStyleChange(
              property,
              this.map.getPaintProperty(sourceId, property),
            );
            return;
          }
          const value = this.map.getPaintProperty(sourceId, property);
          if (value !== undefined) {
            const color =
              typeof value === "number" ? value : normalizeColor(value);
            if (color !== null) {
              this.notifyLayerStyleChange(property, color);
            }
          }
        });
      }
      // Refresh the editor
      this.closeStyleEditor(layerId);
      this.openStyleEditor(layerId);
    });

    const removeBtn = document.createElement("button");
    removeBtn.className = "style-editor-button style-editor-button-remove";
    removeBtn.textContent = this.labels.removeLayer;
    removeBtn.title = this.labels.removeLayerTitle;
    removeBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      this.showRemoveConfirmation(editor, () => {
        this.closeStyleEditor(layerId);
        this.removeLayer(layerId);
      });
    });

    const closeActionBtn = document.createElement("button");
    closeActionBtn.className = "style-editor-button style-editor-button-close";
    closeActionBtn.textContent = this.labels.close;
    closeActionBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      this.closeStyleEditor(layerId);
    });

    actions.appendChild(resetBtn);
    actions.appendChild(removeBtn);
    actions.appendChild(closeActionBtn);

    editor.appendChild(controls);
    editor.appendChild(actions);

    return editor;
  }

  /**
   * Add style controls for a group of native layers of the same type.
   * Changes to any control are applied to all layers in the group.
   */
  private addStyleControlsForNativeGroup(
    container: HTMLElement,
    layerIds: string[],
    primaryLayerId: string,
    layerType: string,
  ): void {
    // Register the group mapping so createColorControl/createSliderControl
    // will apply changes to all layers in the group
    this.nativeLayerGroups.set(primaryLayerId, layerIds);

    this.addStyleControlsForLayerType(container, primaryLayerId, layerType);
  }

  /**
   * Close style editor for a layer
   */
  private closeStyleEditor(layerId: string): void {
    const editor = this.styleEditors.get(layerId);
    if (editor) {
      editor.remove();
      this.styleEditors.delete(layerId);
    }

    // Clean up any native layer group mappings
    this.nativeLayerGroups.clear();

    if (this.state.activeStyleEditor === layerId) {
      this.state.activeStyleEditor = null;
    }
  }

  /**
   * Create style editor UI
   */
  private createStyleEditor(layerId: string): HTMLDivElement | null {
    const layer = this.map.getLayer(layerId);
    if (!layer) return null;

    const editor = document.createElement("div");
    editor.className = "layer-control-style-editor";

    // Header
    const header = document.createElement("div");
    header.className = "style-editor-header";

    const title = document.createElement("span");
    title.className = "style-editor-title";
    title.textContent = this.labels.editStyleTitle;

    const closeBtn = document.createElement("button");
    closeBtn.className = "style-editor-close";
    closeBtn.innerHTML = "&times;";
    closeBtn.title = this.labels.close;
    closeBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      this.closeStyleEditor(layerId);
    });

    header.appendChild(title);
    header.appendChild(closeBtn);

    // Controls container - populate based on layer type
    const controls = document.createElement("div");
    controls.className = "style-editor-controls";

    const layerType = layer.type;
    this.addStyleControlsForLayerType(controls, layerId, layerType);

    // Action buttons
    const actions = document.createElement("div");
    actions.className = "style-editor-actions";

    const resetBtn = document.createElement("button");
    resetBtn.className = "style-editor-button style-editor-button-reset";
    resetBtn.textContent = this.labels.resetStyle;
    resetBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      this.resetLayerStyle(layerId);
    });

    const removeBtn = document.createElement("button");
    removeBtn.className = "style-editor-button style-editor-button-remove";
    removeBtn.textContent = this.labels.removeLayer;
    removeBtn.title = this.labels.removeLayerTitle;
    removeBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      this.showRemoveConfirmation(editor, () => {
        this.closeStyleEditor(layerId);
        this.removeLayer(layerId);
      });
    });

    const closeActionBtn = document.createElement("button");
    closeActionBtn.className = "style-editor-button style-editor-button-close";
    closeActionBtn.textContent = this.labels.close;
    closeActionBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      this.closeStyleEditor(layerId);
    });

    actions.appendChild(resetBtn);
    actions.appendChild(removeBtn);
    actions.appendChild(closeActionBtn);

    editor.appendChild(header);
    editor.appendChild(controls);
    editor.appendChild(actions);

    return editor;
  }

  /**
   * Add style controls based on layer type
   */
  private addStyleControlsForLayerType(
    container: HTMLElement,
    layerId: string,
    layerType: string,
  ): void {
    switch (layerType) {
      case "fill":
        this.addFillControls(container, layerId);
        break;
      case "line":
        this.addLineControls(container, layerId);
        break;
      case "circle":
        this.addCircleControls(container, layerId);
        break;
      case "raster":
        this.addRasterControls(container, layerId);
        break;
      case "symbol":
        this.addSymbolControls(container, layerId);
        break;
      default:
        container.textContent =
          this.labels.styleControlsNotImplemented(layerType);
    }
  }

  /**
   * Add controls for fill layers
   */
  private addFillControls(container: HTMLElement, layerId: string): void {
    if (this.showAllStyleProperties) {
      this.addAllStyleControls(container, layerId, "fill");
      return;
    }
    // Fill Color - try layer definition first, then runtime property
    const style = this.map.getStyle();
    const layer = style.layers?.find((l) => l.id === layerId);
    let fillColor: any = undefined;

    // First try to get from layer definition
    if (
      layer &&
      "paint" in layer &&
      layer.paint &&
      "fill-color" in layer.paint
    ) {
      fillColor = layer.paint["fill-color"];
    }

    // Fallback to runtime property if not in definition
    if (!fillColor) {
      fillColor = this.map.getPaintProperty(layerId, "fill-color");
    }

    const normalizedFillColor = normalizeColor(fillColor || "#088");
    if (normalizedFillColor !== null) {
      this.createColorControl(
        container,
        layerId,
        "fill-color",
        "Fill Color",
        normalizedFillColor,
      );
    }

    this.addFillPatternGroup(container, layerId);

    // Fill Opacity
    const fillOpacity = this.getStyleValue(layerId, "fill-opacity");
    if (fillOpacity !== undefined && typeof fillOpacity === "number") {
      this.createSliderControl(
        container,
        layerId,
        "fill-opacity",
        "Fill Opacity",
        fillOpacity,
        0,
        1,
        0.05,
      );
    }

    // Fill Outline Color
    const outlineColor = this.map.getPaintProperty(
      layerId,
      "fill-outline-color",
    );
    if (outlineColor !== undefined) {
      const normalizedOutlineColor = normalizeColor(outlineColor);
      if (normalizedOutlineColor !== null) {
        this.createColorControl(
          container,
          layerId,
          "fill-outline-color",
          "Outline Color",
          normalizedOutlineColor,
        );
      }
    }
  }

  /** Fill pattern picker group, with the Fill Color re-render hook. */
  private addFillPatternGroup(container: HTMLElement, layerId: string): void {
    const patternGroup = document.createElement("div");
    patternGroup.className = "style-control-group style-control-pattern-group";
    patternGroup.dataset.property = "fill-pattern";
    patternGroup.dataset.layerId = layerId;
    container.appendChild(patternGroup);
    this.renderFillPatternPicker(patternGroup, layerId);

    container
      .querySelector<HTMLInputElement>(
        '.style-control-color-picker[data-property="fill-color"]',
      )
      ?.addEventListener("change", () =>
        this.renderFillPatternPicker(patternGroup, layerId),
      );
  }

  /**
   * `showAllStyleProperties`: add every control the editor supports for a
   * layer type. Controls are created from the style-spec default and then
   * refreshed from the map, so unset properties show their effective value
   * without anything being written to the style.
   */
  private addAllStyleControls(
    container: HTMLElement,
    layerId: string,
    layerType: EditableLayerType,
  ): void {
    for (const spec of STYLE_PROPERTY_SPECS[layerType]) {
      if (spec.kind === "pattern") {
        this.addFillPatternGroup(container, layerId);
        continue;
      }
      const property = spec.property as keyof AllPaintProperties;
      const group =
        spec.kind === "color"
          ? this.createColorControl(
              container,
              layerId,
              property,
              spec.label,
              spec.defaultValue,
              true,
            )
          : this.createSliderControl(
              container,
              layerId,
              property,
              spec.label,
              spec.defaultValue,
              spec.min,
              spec.max,
              spec.step,
              true,
            );
      this.refreshManagedControl(group);
    }
  }

  private renderFillPatternPicker(group: HTMLElement, layerId: string): void {
    group.replaceChildren();

    const targetIds = this.nativeLayerGroups.get(layerId) || [layerId];
    const currentValues = targetIds.map((id) =>
      this.map.getPaintProperty(id, "fill-pattern"),
    );
    const firstValue = currentValues[0];
    const firstValueIsUnset =
      firstValue === undefined || firstValue === null || firstValue === "";
    const mixed = currentValues.some((value) => {
      const valueIsUnset =
        value === undefined || value === null || value === "";
      if (valueIsUnset !== firstValueIsUnset) return true;
      return !valueIsUnset && JSON.stringify(value) !== JSON.stringify(firstValue);
    });
    const current = mixed ? undefined : firstValue;
    const images = listPatternImages(this.map);
    const color = getLayerColor(this.map, layerId, "fill");
    const kind = mixed
      ? "mixed"
      : current === undefined || current === null || current === ""
        ? "none"
        : typeof current === "string"
          ? "constant"
          : "expression";
    const selectedImage =
      kind === "constant"
        ? images.find((entry) => entry.id === current)
        : undefined;
    const missing = kind === "constant" && !selectedImage;
    const nonSdfPatternSelected = currentValues.some(
      (value) =>
        typeof value === "string" &&
        images.some((entry) => entry.id === value && !entry.image.sdf),
    );
    const fillColorPicker = group.parentElement?.querySelector<HTMLInputElement>(
      '.style-control-color-picker[data-property="fill-color"]',
    );
    const fillColorGroup = fillColorPicker?.closest<HTMLElement>(
      ".style-control-group",
    );
    if (fillColorGroup) {
      fillColorGroup.dataset.patternDisabled = String(nonSdfPatternSelected);
      this.syncControlDisabled(fillColorGroup);
    }
    // Outline color is unavailable while any fill pattern is set.
    this.refreshManagedControls(group.parentElement);

    const label = document.createElement("label");
    label.className = "style-control-label";
    label.textContent = this.labels.fillPattern;
    group.appendChild(label);

    const currentLabel = document.createElement("div");
    currentLabel.className = "style-control-pattern-current";
    if (mixed) {
      currentLabel.textContent = this.labels.patternCurrentMultiple;
    } else if (kind === "none") {
      currentLabel.textContent = this.labels.patternCurrentNone;
    } else if (kind === "constant" && missing) {
      currentLabel.textContent = this.labels.patternCurrentNotLoaded(
        String(current),
      );
    } else if (kind === "constant") {
      currentLabel.textContent = this.labels.patternCurrent(String(current));
    } else {
      currentLabel.textContent = this.labels.patternCurrentExpression;
    }
    group.appendChild(currentLabel);

    const list = document.createElement("div");
    list.className = "style-control-pattern-list";
    list.setAttribute("role", "listbox");
    list.setAttribute("aria-label", this.labels.fillPatternAriaLabel);

    const addOption = (
      patternId: string | null,
      optionLabel: string,
      image?: FillPatternImage,
      disabled = false,
    ): void => {
      const option = document.createElement("button");
      option.className = "style-control-pattern-option";
      option.type = "button";
      option.setAttribute("role", "option");
      option.dataset.patternId = patternId ?? "";
      option.title = optionLabel;
      option.disabled = disabled;
      option.setAttribute(
        "aria-selected",
        String(
          !mixed &&
            ((patternId === null && kind === "none") ||
              (kind === "constant" && patternId === current)),
        ),
      );

      const swatch = document.createElement("span");
      swatch.className = "style-control-pattern-swatch";
      swatch.innerHTML = createLayerSymbolSVG("fill", color, {
        fillPattern: image,
        size: 20,
      });

      const name = document.createElement("span");
      name.className = "style-control-pattern-name";
      name.textContent = optionLabel;
      option.append(swatch, name);

      if (image?.sdf) {
        const badge = document.createElement("span");
        badge.className = "style-control-pattern-badge";
        badge.textContent = "SDF";
        option.appendChild(badge);
      }

      if (!disabled) {
        option.addEventListener("click", (event) => {
          event.stopPropagation();
          if (option.getAttribute("aria-selected") === "true") return;

          const value = patternId ?? undefined;
          for (const id of targetIds) {
            this.map.setPaintProperty(id, "fill-pattern", value);
          }
          this.notifyLayerStyleChange("fill-pattern", value);
          this.renderFillPatternPicker(group, layerId);
          group
            .querySelector<HTMLButtonElement>(
              '.style-control-pattern-option[aria-selected="true"]',
            )
            ?.focus();
        });
      }
      list.appendChild(option);
    };

    if (missing) {
      addOption(
        current as string,
        this.labels.patternOptionNotLoaded(String(current)),
        undefined,
        true,
      );
    }
    addOption(null, this.labels.patternNone);
    images.forEach(({ id, image }) => addOption(id, id, image));
    group.appendChild(list);

    if (images.length === 0) {
      const empty = document.createElement("div");
      empty.className = "style-control-pattern-empty";
      empty.textContent = this.labels.noImagesInStyle;
      group.appendChild(empty);
    }

    const hint = document.createElement("div");
    hint.className = "style-control-pattern-hint";
    if (mixed) {
      hint.textContent = nonSdfPatternSelected
        ? this.labels.patternMixedNonSdf
        : this.labels.patternMixed;
    } else if (kind === "none" || kind === "expression") {
      hint.hidden = true;
    } else if (missing) {
      hint.textContent = this.labels.patternNotLoaded;
    } else if (selectedImage?.image.sdf) {
      hint.textContent = this.labels.patternSdf;
    } else {
      hint.textContent = this.labels.patternOwnColors;
    }
    group.appendChild(hint);
  }

  /**
   * Add controls for line layers
   */
  private addLineControls(container: HTMLElement, layerId: string): void {
    if (this.showAllStyleProperties) {
      this.addAllStyleControls(container, layerId, "line");
      return;
    }
    // Line Color - try layer definition first, then runtime property
    const style = this.map.getStyle();
    const layer = style.layers?.find((l) => l.id === layerId);
    let lineColor: any = undefined;

    // First try to get from layer definition
    if (
      layer &&
      "paint" in layer &&
      layer.paint &&
      "line-color" in layer.paint
    ) {
      lineColor = layer.paint["line-color"];
    }

    // Fallback to runtime property if not in definition
    if (!lineColor) {
      lineColor = this.map.getPaintProperty(layerId, "line-color");
    }

    const normalizedLineColor = normalizeColor(lineColor || "#000");
    if (normalizedLineColor !== null) {
      this.createColorControl(
        container,
        layerId,
        "line-color",
        "Line Color",
        normalizedLineColor,
      );
    }

    // Line Width
    const lineWidth = this.map.getPaintProperty(layerId, "line-width");
    this.createSliderControl(
      container,
      layerId,
      "line-width",
      "Line Width",
      typeof lineWidth === "number" ? lineWidth : 1,
      0,
      20,
      0.5,
    );

    // Line Opacity
    const lineOpacity = this.getStyleValue(layerId, "line-opacity");
    if (lineOpacity !== undefined && typeof lineOpacity === "number") {
      this.createSliderControl(
        container,
        layerId,
        "line-opacity",
        "Line Opacity",
        lineOpacity,
        0,
        1,
        0.05,
      );
    }

    // Line Blur
    const lineBlur = this.map.getPaintProperty(layerId, "line-blur");
    if (lineBlur !== undefined && typeof lineBlur === "number") {
      this.createSliderControl(
        container,
        layerId,
        "line-blur",
        "Line Blur",
        lineBlur,
        0,
        5,
        0.1,
      );
    }
  }

  /**
   * Add controls for circle layers
   */
  private addCircleControls(container: HTMLElement, layerId: string): void {
    if (this.showAllStyleProperties) {
      this.addAllStyleControls(container, layerId, "circle");
      return;
    }
    // Circle Color - try layer definition first, then runtime property
    const style = this.map.getStyle();
    const layer = style.layers?.find((l) => l.id === layerId);
    let circleColor: any = undefined;

    // First try to get from layer definition
    if (
      layer &&
      "paint" in layer &&
      layer.paint &&
      "circle-color" in layer.paint
    ) {
      circleColor = layer.paint["circle-color"];
    }

    // Fallback to runtime property if not in definition
    if (!circleColor) {
      circleColor = this.map.getPaintProperty(layerId, "circle-color");
    }

    const normalizedCircleColor = normalizeColor(circleColor || "#000");
    if (normalizedCircleColor !== null) {
      this.createColorControl(
        container,
        layerId,
        "circle-color",
        "Circle Color",
        normalizedCircleColor,
      );
    }

    // Circle Radius
    const circleRadius = this.map.getPaintProperty(layerId, "circle-radius");
    this.createSliderControl(
      container,
      layerId,
      "circle-radius",
      "Radius",
      typeof circleRadius === "number" ? circleRadius : 5,
      0,
      40,
      0.5,
    );

    // Circle Opacity
    const circleOpacity = this.getStyleValue(layerId, "circle-opacity");
    if (circleOpacity !== undefined && typeof circleOpacity === "number") {
      this.createSliderControl(
        container,
        layerId,
        "circle-opacity",
        "Opacity",
        circleOpacity,
        0,
        1,
        0.05,
      );
    }

    // Circle Stroke Color
    const strokeColor = this.map.getPaintProperty(
      layerId,
      "circle-stroke-color",
    );
    if (strokeColor !== undefined) {
      const normalizedStrokeColor = normalizeColor(strokeColor);
      if (normalizedStrokeColor !== null) {
        this.createColorControl(
          container,
          layerId,
          "circle-stroke-color",
          "Stroke Color",
          normalizedStrokeColor,
        );
      }
    }

    // Circle Stroke Width
    const strokeWidth = this.map.getPaintProperty(
      layerId,
      "circle-stroke-width",
    );
    if (strokeWidth !== undefined && typeof strokeWidth === "number") {
      this.createSliderControl(
        container,
        layerId,
        "circle-stroke-width",
        "Stroke Width",
        strokeWidth,
        0,
        10,
        0.1,
      );
    }
  }

  /**
   * Add controls for raster layers
   */
  private addRasterControls(container: HTMLElement, layerId: string): void {
    if (this.showAllStyleProperties) {
      this.addAllStyleControls(container, layerId, "raster");
      return;
    }
    // Raster Opacity
    const rasterOpacity = this.getStyleValue(layerId, "raster-opacity");
    this.createSliderControl(
      container,
      layerId,
      "raster-opacity",
      "Opacity",
      typeof rasterOpacity === "number" ? rasterOpacity : 1,
      0,
      1,
      0.05,
    );

    // Raster Brightness Min
    const brightnessMin = this.map.getPaintProperty(
      layerId,
      "raster-brightness-min",
    );
    this.createSliderControl(
      container,
      layerId,
      "raster-brightness-min",
      "Brightness Min",
      typeof brightnessMin === "number" ? brightnessMin : 0,
      -1,
      1,
      0.05,
    );

    // Raster Brightness Max
    const brightnessMax = this.map.getPaintProperty(
      layerId,
      "raster-brightness-max",
    );
    this.createSliderControl(
      container,
      layerId,
      "raster-brightness-max",
      "Brightness Max",
      typeof brightnessMax === "number" ? brightnessMax : 1,
      -1,
      1,
      0.05,
    );

    // Raster Saturation
    const saturation = this.map.getPaintProperty(layerId, "raster-saturation");
    this.createSliderControl(
      container,
      layerId,
      "raster-saturation",
      "Saturation",
      typeof saturation === "number" ? saturation : 0,
      -1,
      1,
      0.05,
    );

    // Raster Contrast
    const contrast = this.map.getPaintProperty(layerId, "raster-contrast");
    this.createSliderControl(
      container,
      layerId,
      "raster-contrast",
      "Contrast",
      typeof contrast === "number" ? contrast : 0,
      -1,
      1,
      0.05,
    );

    // Raster Hue Rotate
    const hueRotate = this.map.getPaintProperty(layerId, "raster-hue-rotate");
    this.createSliderControl(
      container,
      layerId,
      "raster-hue-rotate",
      "Hue Rotate",
      typeof hueRotate === "number" ? hueRotate : 0,
      0,
      350,
      5,
    );
  }

  /**
   * Add controls for symbol layers
   */
  private addSymbolControls(container: HTMLElement, layerId: string): void {
    if (this.showAllStyleProperties) {
      this.addAllStyleControls(container, layerId, "symbol");
      return;
    }
    // Text Color
    const textColor = this.map.getPaintProperty(layerId, "text-color");
    if (textColor !== undefined) {
      const normalizedTextColor = normalizeColor(textColor);
      if (normalizedTextColor !== null) {
        this.createColorControl(
          container,
          layerId,
          "text-color",
          "Text Color",
          normalizedTextColor,
        );
      }
    }
    // Text Opacity
    const textOpacity = this.map.getPaintProperty(layerId, "text-opacity");
    if (textOpacity !== undefined && typeof textOpacity === "number") {
      this.createSliderControl(
        container,
        layerId,
        "text-opacity",
        "Text Opacity",
        textOpacity,
        0,
        1,
        0.05,
      );
    }

    // Icon Opacity
    const iconOpacity = this.getStyleValue(layerId, "icon-opacity");
    if (iconOpacity !== undefined && typeof iconOpacity === "number") {
      this.createSliderControl(
        container,
        layerId,
        "icon-opacity",
        "Icon Opacity",
        iconOpacity,
        0,
        1,
        0.05,
      );
    }
  }

  /**
   * Notify the host that a paint property changed through the style editor.
   * Reports the layer the active style editor belongs to (`activeStyleEditor`),
   * not the internal native sub-layer id a control may edit, so consumers can
   * map the change back to their own layer model.
   */
  private notifyLayerStyleChange(property: string, value: unknown): void {
    const layerId = this.state.activeStyleEditor;
    if (layerId && this.onLayerStyleChange) {
      this.onLayerStyleChange(layerId, property, value);
    }
  }

  /**
   * Re-read an open style editor's controls from the current map paint so they
   * reflect changes made elsewhere (e.g. an external sidebar writing the same
   * paint properties). Setting input `.value` programmatically does not
   * dispatch an `input` event, so this never re-triggers
   * {@link LayerControlOptions.onLayerStyleChange}. The control the user is
   * actively dragging (the focused input) is left untouched so the refresh
   * does not fight an in-progress drag.
   *
   * @param layerId Restrict the refresh to one layer's editor. Defaults to the
   *   currently active editor. No-op when that editor is not open.
   */
  public refreshStyleEditor(layerId?: string): void {
    const targetId = layerId ?? this.state.activeStyleEditor;
    if (!targetId) return;
    const editor = this.styleEditors.get(targetId);
    if (editor) {
      this.syncStyleEditorControlsFromMap(editor);
    }
  }

  /**
   * Update every slider/color control in a style editor from the layer's
   * current map paint. Each control records the layer it reads from in
   * `dataset.layerId` (see createSliderControl/createColorControl).
   */
  private syncStyleEditorControlsFromMap(editor: HTMLElement): void {
    const active = document.activeElement;

    const sliders = editor.querySelectorAll(
      ".style-control-slider",
    ) as NodeListOf<HTMLInputElement>;
    sliders.forEach((slider) => {
      if (
        slider === active ||
        slider.parentElement?.querySelector(".style-control-number-input") === active
      ) return;
      const property = slider.dataset.property as keyof AllPaintProperties | undefined;
      const sourceId = slider.dataset.layerId;
      if (!property || !sourceId) return;
      const value = this.getStyleValue(sourceId, property);
      if (typeof value === "number") {
        slider.value = String(value);
        const valueDisplay = slider.parentElement?.querySelector(
          ".style-control-value",
        );
        if (valueDisplay) {
          const step = parseFloat(slider.step);
          valueDisplay.textContent = formatNumericValue(value, step);
        }
      }
    });

    const colorPickers = editor.querySelectorAll(
      ".style-control-color-picker",
    ) as NodeListOf<HTMLInputElement>;
    colorPickers.forEach((picker) => {
      if (picker === active) return;
      const property = picker.dataset.property as keyof AllPaintProperties | undefined;
      const sourceId = picker.dataset.layerId;
      if (!property || !sourceId) return;
      const value = this.map.getPaintProperty(sourceId, property);
      if (value !== undefined) {
        const hexColor = normalizeColor(value);
        if (hexColor === null) return;
        picker.value = hexColor;
        const hexDisplay = picker.parentElement?.querySelector(
          ".style-control-color-value",
        ) as HTMLInputElement | null;
        if (hexDisplay) hexDisplay.value = hexColor;
      }
    });
    this.refreshManagedControls(editor);
    editor
      .querySelectorAll<HTMLElement>(".style-control-pattern-group")
      .forEach((group) => {
        const sourceId = group.dataset.layerId;
        if (sourceId) this.renderFillPatternPicker(group, sourceId);
      });

  }

  /**
   * Name of a style property in the editor: the translation from
   * `labels.styleProperties` when given, otherwise the built-in English name.
   */
  private styleLabel(property: string, fallback: string): string {
    return this.labels.styleProperties[property] ?? fallback;
  }

  /**
   * Create a color control
   */
  private createColorControl(
    container: HTMLElement,
    layerId: string,
    property: keyof AllPaintProperties,
    label: string,
    initialValue: string,
    managed = false,
  ): HTMLElement {
    label = this.styleLabel(property, label);
    const controlGroup = document.createElement("div");
    controlGroup.className = "style-control-group";
    if (managed) controlGroup.dataset.managed = "true";

    const labelEl = document.createElement("label");
    labelEl.className = "style-control-label";
    labelEl.textContent = label;

    const inputWrapper = document.createElement("div");
    inputWrapper.className = "style-control-color-group";

    const colorInput = document.createElement("input");
    colorInput.type = "color";
    colorInput.className = "style-control-color-picker";
    colorInput.value = initialValue;
    colorInput.dataset.property = property;
    // The layer to read this property back from when refreshing the editor
    // from the map (see refreshStyleEditor). For native sub-layer groups this
    // is the primary group member; the rest stay in sync with it.
    colorInput.dataset.layerId = layerId;

    const hexDisplay = document.createElement("input");
    hexDisplay.type = "text";
    hexDisplay.className = "style-control-color-value";
    hexDisplay.value = initialValue;
    hexDisplay.readOnly = true;

    colorInput.addEventListener("input", () => {
      const color = colorInput.value;
      hexDisplay.value = color;
      const targetIds = this.nativeLayerGroups.get(layerId) || [layerId];
      for (const id of targetIds) {
        this.map.setPaintProperty(id, property, color);
      }
      this.notifyLayerStyleChange(property, color);
      if (managed) this.refreshManagedControls(controlGroup.parentElement, property);
    });

    inputWrapper.appendChild(colorInput);
    inputWrapper.appendChild(hexDisplay);

    controlGroup.appendChild(labelEl);
    controlGroup.appendChild(inputWrapper);

    container.appendChild(controlGroup);
    return controlGroup;
  }

  /**
   * Create a slider control
   */
  private createSliderControl(
    container: HTMLElement,
    layerId: string,
    property: keyof AllPaintProperties,
    label: string,
    initialValue: number,
    min: number,
    max: number,
    step: number,
    managed = false,
  ): HTMLElement {
    label = this.styleLabel(property, label);
    const controlGroup = document.createElement("div");
    controlGroup.className = "style-control-group";
    if (managed) controlGroup.dataset.managed = "true";

    const labelEl = document.createElement("label");
    labelEl.className = "style-control-label";
    labelEl.textContent = label;

    const inputWrapper = document.createElement("div");
    inputWrapper.className = "style-control-input-wrapper";

    const slider = document.createElement("input");
    slider.type = "range";
    slider.className = "style-control-slider";
    slider.min = String(min);
    slider.max = String(max);
    slider.step = String(step);
    slider.value = String(initialValue);
    slider.dataset.property = property;
    // The layer to read this property back from when refreshing the editor
    // from the map (see refreshStyleEditor). For native sub-layer groups this
    // is the primary group member; the rest stay in sync with it.
    slider.dataset.layerId = layerId;

    const valueDisplay = document.createElement("button");
    valueDisplay.type = "button";
    valueDisplay.className = "style-control-value";
    valueDisplay.textContent = formatNumericValue(initialValue, step);
    valueDisplay.title = this.labels.editExactValueTitle(label);
    valueDisplay.setAttribute(
      "aria-label",
      this.labels.editValueAriaLabel(label),
    );

    const updateValue = (value: number) => {
      // A range input may snap its thumb to a coarse step. Keep the exact
      // value in the display and paint rather than reading it back from the slider.
      slider.value = String(value);
      valueDisplay.textContent = formatNumericValue(value, step);
      if (this.getAdapterOwnedOpacityProperty(layerId) === property) {
        // The adapter folds in its folder opacity and records the layer's own
        // value; writing the paint property here would bypass both.
        this.changeLayerOpacity(layerId, value);
        const layerState = this.state.layerStates[layerId];
        this.updateUIForLayer(layerId, layerState?.visible ?? true, value);
      } else {
        const targetIds = this.nativeLayerGroups.get(layerId) || [layerId];
        for (const id of targetIds) {
          this.map.setPaintProperty(id, property, value);
        }
      }
      this.notifyLayerStyleChange(property, value);
    };

    slider.addEventListener("input", () => {
      updateValue(parseFloat(slider.value));
    });

    valueDisplay.addEventListener("click", (event) => {
      event.stopPropagation();
      const input = document.createElement("input");
      input.type = "number";
      input.className = "style-control-number-input";
      input.min = String(min);
      input.max = String(max);
      // Exact entry uses the display precision, not the coarse slider increment.
      const decimals = formatNumericValue(0, step).split(".")[1]?.length ?? 0;
      input.step = String(10 ** -decimals);
      input.value = valueDisplay.textContent ?? "";
      input.setAttribute("aria-label", label);
      input.addEventListener("click", (event) => event.stopPropagation());
      input.addEventListener("pointerdown", (event) => event.stopPropagation());

      // Match the opacity popup: Enter/blur apply, Escape cancels, and a
      // key-triggered settlement must not apply again when focus moves.
      let settled = false;
      const settle = (apply: boolean) => {
        if (settled) return;
        settled = true;
        const value = input.valueAsNumber;
        input.replaceWith(valueDisplay);
        if (apply && Number.isFinite(value)) {
          updateValue(Number(formatNumericValue(clamp(value, min, max), step)));
        }
      };
      input.addEventListener("keydown", (event) => {
        if (event.key === "Enter" || event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          settle(event.key === "Enter");
          valueDisplay.focus();
        }
      });
      input.addEventListener("blur", () => settle(true));

      valueDisplay.replaceWith(input);
      input.focus();
      input.select();
    });

    inputWrapper.appendChild(slider);
    inputWrapper.appendChild(valueDisplay);

    controlGroup.appendChild(labelEl);
    controlGroup.appendChild(inputWrapper);

    container.appendChild(controlGroup);
    return controlGroup;
  }

  /**
   * Read the effective value a managed (`showAllStyleProperties`) control
   * should display: the layer's own value, else the inherited value, else the
   * style-spec default. Returns `expressionOf` (the property whose value is
   * not editable) when that value is an expression or otherwise not a plain
   * number/color.
   */
  private resolveEffectiveValue(
    layerId: string,
    spec: Exclude<StylePropertySpec, { kind: "pattern" }>,
  ): { value: string | number } | { expressionOf: string } {
    if (
      spec.kind === "slider" &&
      this.getAdapterOwnedOpacityProperty(layerId) === spec.property
    ) {
      // The adapter owns this layer's opacity; the map paint is folded.
      return { value: this.getStyleValue(layerId, spec.property as keyof AllPaintProperties) as number };
    }
    const raw = this.map.getPaintProperty(
      layerId,
      spec.property as keyof AllPaintProperties,
    );
    if (isUnsetValue(raw)) {
      const parent =
        spec.kind === "color" && spec.inheritsFrom
          ? STYLE_PROPERTY_SPEC_BY_PROPERTY[spec.inheritsFrom]
          : undefined;
      if (parent && parent.kind !== "pattern") {
        return this.resolveEffectiveValue(layerId, parent);
      }
      return { value: spec.defaultValue };
    }
    const value =
      spec.kind === "slider"
        ? typeof raw === "number"
          ? raw
          : null
        : normalizeColor(raw);
    return value === null ? { expressionOf: spec.property } : { value };
  }

  /**
   * Explain why a managed control cannot take effect on any of the layers it
   * edits (style-spec `requires` dependencies), or null when it can. With
   * grouped native sublayers the control stays enabled while at least one
   * layer in the group can still use the edit.
   */
  private getDependencyReason(
    targetIds: string[],
    property: string,
  ): string | null {
    const paint = (id: string, prop: string) =>
      this.map.getPaintProperty(id, prop as keyof AllPaintProperties);
    const layout = (id: string, prop: string) =>
      this.map.getLayoutProperty(id, prop as never);
    switch (property) {
      case "fill-outline-color":
        if (targetIds.every((id) => paint(id, "fill-antialias") === false)) {
          return this.labels.outlineNeedsAntialias;
        }
        if (targetIds.every((id) => !isUnsetValue(paint(id, "fill-pattern")))) {
          return this.labels.outlineWithFillPattern;
        }
        return null;
      case "line-color":
        return targetIds.every((id) => !isUnsetValue(paint(id, "line-pattern")))
          ? this.labels.lineColorWithLinePattern
          : null;
      case "text-color":
      case "text-opacity":
        return targetIds.every((id) => isUnsetValue(layout(id, "text-field")))
          ? this.labels.needsTextField
          : null;
      case "icon-opacity":
        return targetIds.every((id) => isUnsetValue(layout(id, "icon-image")))
          ? this.labels.needsIconImage
          : null;
      default:
        return null;
    }
  }

  /**
   * Re-evaluate every managed control under `root` from the current map
   * state (see {@link refreshManagedControl}). `inheritsFrom` limits the pass
   * to controls whose unset value follows that property.
   */
  private refreshManagedControls(
    root: ParentNode | null | undefined,
    inheritsFrom?: string,
  ): void {
    root
      ?.querySelectorAll<HTMLElement>('.style-control-group[data-managed="true"]')
      .forEach((group) => this.refreshManagedControl(group, inheritsFrom));
  }

  /**
   * Update a managed control's displayed value and its enabled/disabled state
   * with explanation from the current map state. Reads only; never writes to
   * the map.
   */
  private refreshManagedControl(
    group: HTMLElement,
    inheritsFrom?: string,
  ): void {
    const input = group.querySelector<HTMLInputElement>("[data-property]");
    const property = input?.dataset.property;
    const sourceId = input?.dataset.layerId;
    const spec = property ? STYLE_PROPERTY_SPEC_BY_PROPERTY[property] : undefined;
    if (!input || !sourceId || !spec || spec.kind === "pattern") return;
    if (
      inheritsFrom &&
      !(spec.kind === "color" && spec.inheritsFrom === inheritsFrom)
    ) {
      return;
    }

    const targetIds = this.nativeLayerGroups.get(sourceId) || [sourceId];
    const effective = this.resolveEffectiveValue(sourceId, spec);
    const expressionOf =
      "expressionOf" in effective
        ? effective.expressionOf
        : targetIds
            .map((id) => this.resolveEffectiveValue(id, spec))
            .find((entry) => "expressionOf" in entry)?.expressionOf;

    let reason = this.getDependencyReason(targetIds, spec.property);
    if (reason === null && expressionOf) {
      const owner = STYLE_PROPERTY_SPEC_BY_PROPERTY[expressionOf];
      const ownerLabel =
        owner && owner.kind !== "pattern"
          ? this.styleLabel(owner.property, owner.label)
          : expressionOf;
      reason =
        expressionOf === spec.property
          ? this.labels.expressionNotEditable(
              this.styleLabel(spec.property, spec.label),
            )
          : this.labels.inheritsExpression(ownerLabel);
    }

    // Leave a control the user is dragging alone, as refreshStyleEditor does.
    if ("value" in effective && input !== document.activeElement) {
      input.value = String(effective.value);
      if (spec.kind === "slider") {
        const display = group.querySelector(".style-control-value");
        if (display) {
          display.textContent = formatNumericValue(
            Number(effective.value),
            spec.step,
          );
        }
      } else {
        const hex = group.querySelector<HTMLInputElement>(
          ".style-control-color-value",
        );
        if (hex) hex.value = String(effective.value);
      }
    }

    this.setControlUnavailableReason(group, reason);
  }

  /** Show or clear the explanation for a disabled managed control. */
  private setControlUnavailableReason(
    group: HTMLElement,
    reason: string | null,
  ): void {
    let reasonEl = group.querySelector<HTMLElement>(".style-control-reason");
    // Any string, even an empty translation, marks the control unavailable.
    if (reason !== null) {
      group.dataset.unavailableReason = reason;
      group.title = reason;
      if (!reasonEl) {
        reasonEl = document.createElement("div");
        reasonEl.className = "style-control-reason";
        group.appendChild(reasonEl);
      }
      reasonEl.textContent = reason;
    } else {
      delete group.dataset.unavailableReason;
      group.removeAttribute("title");
      reasonEl?.remove();
    }
    group.classList.toggle("style-control-group-disabled", reason !== null);
    this.syncControlDisabled(group);
  }

  /**
   * A control's inputs are disabled while it is unavailable (dependency or
   * expression) or while a non-SDF fill pattern owns its color.
   */
  private syncControlDisabled(group: HTMLElement): void {
    const disabled =
      group.dataset.unavailableReason !== undefined ||
      group.dataset.patternDisabled === "true";
    group.querySelectorAll<HTMLInputElement>("input").forEach((input) => {
      input.disabled = disabled;
    });
  }

  /**
   * Unset properties that a managed control added on top of the layer's
   * original style, so Reset Style returns the layer to what it was before the
   * user edited a control the original style never set.
   */
  private clearUserAddedProperties(editor: HTMLElement): void {
    editor
      .querySelectorAll<HTMLElement>(
        '.style-control-group[data-managed="true"] [data-property]',
      )
      .forEach((control) => {
        const property = control.dataset.property as
          | keyof AllPaintProperties
          | undefined;
        const sourceId = control.dataset.layerId;
        if (!property || !sourceId) return;
        let cleared = false;
        for (const id of this.nativeLayerGroups.get(sourceId) || [sourceId]) {
          const original = this.state.originalStyles.get(id);
          if (!original || property in original.paint) continue;
          if (this.map.getPaintProperty(id, property) === undefined) continue;
          this.map.setPaintProperty(id, property, undefined);
          cleared = true;
        }
        if (cleared) this.notifyLayerStyleChange(property, undefined);
      });
  }

  /**
   * Reset layer style to original
   */
  private resetLayerStyle(layerId: string): void {
    const originalStyle = this.state.originalStyles.get(layerId);
    if (!originalStyle) return;

    // Restore original paint properties
    restoreOriginalStyle(this.map, layerId, this.state.originalStyles);
    // The restored paint value is not the layer's own opacity when an adapter
    // owns it; re-apply the adapter's value so the map stays consistent with it.
    if (this.getAdapterOwnedOpacityProperty(layerId) !== null) {
      this.customLayerRegistry?.setOpacity(
        layerId,
        this.customLayerRegistry.getLayerState(layerId)!.opacity,
      );
    }

    // Update UI controls to reflect the reset values
    const editor = this.styleEditors.get(layerId);
    if (editor && this.showAllStyleProperties) {
      this.clearUserAddedProperties(editor);
    }
    if (editor) {
      // Update all slider controls
      const sliders = editor.querySelectorAll(
        ".style-control-slider",
      ) as NodeListOf<HTMLInputElement>;
      sliders.forEach((slider) => {
        const property = slider.dataset.property as keyof AllPaintProperties | undefined;
        if (property) {
          const value = this.getStyleValue(layerId, property);
          if (value !== undefined && typeof value === "number") {
            slider.value = String(value);
            // Update value display
            const valueDisplay = slider.parentElement?.querySelector(
              ".style-control-value",
            );
            if (valueDisplay) {
              const step = parseFloat(slider.step);
              valueDisplay.textContent = formatNumericValue(value, step);
            }
            this.notifyLayerStyleChange(property, value);
          }
        }
      });

      // Update all color controls
      const colorPickers = editor.querySelectorAll(
        ".style-control-color-picker",
      ) as NodeListOf<HTMLInputElement>;
      colorPickers.forEach((picker) => {
        const property = picker.dataset.property as keyof AllPaintProperties | undefined;
        if (property) {
          const value = this.map.getPaintProperty(layerId, property);
          if (value !== undefined) {
            const hexColor = normalizeColor(value);
            if (hexColor === null) return;
            picker.value = hexColor;
            // Update hex display
            const hexDisplay = picker.parentElement?.querySelector(
              ".style-control-color-value",
            ) as HTMLInputElement | null;
            if (hexDisplay) {
              hexDisplay.value = hexColor;
            }
            this.notifyLayerStyleChange(property, hexColor);
          }
        }
      });
      editor
        .querySelectorAll<HTMLElement>(".style-control-pattern-group")
        .forEach((group) => {
          const sourceId = group.dataset.layerId || layerId;
          this.renderFillPatternPicker(group, sourceId);
          this.notifyLayerStyleChange(
            "fill-pattern",
            this.map.getPaintProperty(sourceId, "fill-pattern"),
          );
        });
      this.refreshManagedControls(editor);
    }
  }

  /**
   * Read the visibility and opacity a layer's panel row should show. A native
   * layer an adapter manages reports its own values; the map's paint and layout
   * hold those combined with the adapter's folder settings, so reading them
   * back would corrupt the row.
   * @param layerId The layer ID
   * @param layerType The layer's map type
   */
  private readLayerRowState(
    layerId: string,
    layerType: string,
  ): { visible: boolean; opacity: number } {
    const adapterState = this.customLayerRegistry?.getLayerState(layerId);
    const visibility = this.map.getLayoutProperty(layerId, "visibility");
    return {
      visible: adapterState?.visible ?? visibility !== "none",
      opacity:
        adapterState?.opacity ?? getLayerOpacity(this.map, layerId, layerType),
    };
  }

  /**
   * Update layer states from map (sync UI with map)
   */
  private updateLayerStatesFromMap(): void {
    if (this.state.userInteractingWithSlider) {
      return; // Don't update while user is dragging
    }

    // Find the rows once. Looking each layer's row up by scanning every row made a sync cost
    // layers x rows, and a sync runs on every styledata and data event: with a few hundred
    // layers that froze the page.
    const rows = this.rowsByLayerId();

    Object.keys(this.state.layerStates).forEach((layerId) => {
      try {
        // Skip custom layers - they manage their own state via adapters
        if (this.state.layerStates[layerId]?.isCustomLayer) {
          return;
        }

        // Skip Background layer group
        if (layerId === "Background") {
          return;
        }

        const layer = this.map.getLayer(layerId);
        if (!layer) return;

        const { visible: isVisible, opacity } = this.readLayerRowState(
          layerId,
          layer.type,
        );

        // Update local state
        if (this.state.layerStates[layerId]) {
          this.state.layerStates[layerId].visible = isVisible;
          this.state.layerStates[layerId].opacity = opacity;
        }

        // Update UI
        this.updateUIForLayer(layerId, isVisible, opacity, rows);
      } catch (error) {
        console.warn(`Failed to update state for layer ${layerId}:`, error);
      }
    });
  }

  /**
   * Update UI elements for a specific layer
   */
  private updateUIForLayer(
    layerId: string,
    visible: boolean,
    opacity: number,
    rows: Map<string, HTMLElement[]> = this.rowsByLayerId(),
  ): void {
    for (const item of rows.get(layerId) ?? []) {
      const checkbox = item.querySelector(
        ".layer-control-checkbox",
      ) as HTMLInputElement;
      const opacitySlider = item.querySelector(
        ".layer-control-opacity",
      ) as HTMLInputElement;

      if (checkbox) {
        checkbox.checked = visible;
      }

      if (opacitySlider) {
        opacitySlider.value = String(opacity);
        opacitySlider.title = this.labels.opacityTitle(
          Math.round(opacity * 100),
        );
      }
    }
  }

  /**
   * The panel's layer rows, by layer ID
   */
  private rowsByLayerId(): Map<string, HTMLElement[]> {
    const rows = new Map<string, HTMLElement[]>();
    this.panel
      .querySelectorAll<HTMLElement>(".layer-control-item")
      .forEach((item) => {
        const id = item.dataset.layerId;
        if (id === undefined) return;
        const list = rows.get(id);
        if (list) list.push(item);
        else rows.set(id, [item]);
      });
    return rows;
  }

  /**
   * Check for new layers and add them to the control, remove deleted layers
   */
  private checkForNewLayers(): void {
    // Skip checking for new layers during style operations to prevent race conditions
    // that could incorrectly delete custom layers
    if (this.state.isStyleOperationInProgress) {
      return;
    }

    try {
      const style = this.map.getStyle();
      if (!style || !style.layers) {
        return;
      }

      const currentMapLayerIds = new Set(style.layers.map((layer) => layer.id));

      // Check if we're in auto-detect mode (no specific layers were specified)
      const isAutoDetectMode =
        this.targetLayers.length === 0 ||
        (this.targetLayers.length === 1 &&
          this.targetLayers[0] === "Background") ||
        this.targetLayers.every(
          (id) => id === "Background" || this.state.layerStates[id],
        );

      // Track whether new layers were added so the panel can be rebuilt in the
      // correct stacking order afterwards (appending items would otherwise place
      // a newly added layer at the bottom, below the Background group).
      let layersAdded = false;

      // Find new layers that aren't in our state yet
      const newLayers: string[] = [];

      // Detection priority for NEW layers (added after control):
      // 1. basemapLayerIds (from basemapStyleUrl) - most reliable
      // 2. initialLayerIds - layer NOT in initialLayerIds means it was added after control
      // 3. Source-based heuristics - fallback
      const useBasemapStyleDetection =
        this.hasBasemapLayerIds();
      const useInitialLayerDetection =
        !useBasemapStyleDetection &&
        this.initialLayerIds !== null &&
        this.initialLayerIds.size > 0;

      currentMapLayerIds.forEach((layerId) => {
        if (layerId !== "Background" && !this.state.layerStates[layerId]) {
          const layer = this.map.getLayer(layerId);
          if (layer) {
            // Always skip layers that were present when control was initialized
            // These are background/basemap layers and should stay grouped under "Background"
            if (
              this.initialLayerIds !== null &&
              this.initialLayerIds.has(layerId)
            ) {
              // Layer was in initial set - it's a background layer, skip it
              return;
            }

            // In auto-detect mode, apply additional filtering
            if (isAutoDetectMode) {
              // Skip drawn layers if excludeDrawnLayers is enabled
              if (this.excludeDrawnLayers && this.isDrawnLayer(layerId)) {
                return;
              }

              // Skip layers matching user-defined exclusion patterns
              if (this.isExcludedByPattern(layerId)) {
                return;
              }

              // Skip layers that are not user-added (i.e., background/basemap layers)
              if (!this.isUserAddedLayer(layerId)) {
                return;
              }

              if (useBasemapStyleDetection) {
                // Use basemap style layer IDs - if layer is in basemap, skip it
                if (this.basemapLayerIds!.has(layerId)) {
                  return;
                }
              } else if (useInitialLayerDetection) {
                // Layer NOT in initialLayerIds means it was added AFTER control
                // These are definitely user-added layers and should be included
                if (this.initialLayerIds!.has(layerId)) {
                  // Layer was in initial set - check source-based heuristics
                  const userAddedSourceIds = this.detectUserAddedSources();
                  const sourceId = (layer as any).source;
                  if (!sourceId || !userAddedSourceIds.has(sourceId)) {
                    return;
                  }
                }
                // Layer NOT in initialLayerIds - it's new, include it
              } else {
                // Fall back to source-based heuristics
                const userAddedSourceIds = this.detectUserAddedSources();
                const sourceId = (layer as any).source;
                if (!sourceId || !userAddedSourceIds.has(sourceId)) {
                  return;
                }
              }
            }
            newLayers.push(layerId);
          }
        }
      });

      // Find removed layers that are still in our state
      // Skip custom layers - they have their own removal mechanism via the adapter
      const removedLayers: string[] = [];
      Object.keys(this.state.layerStates).forEach((layerId) => {
        const state = this.state.layerStates[layerId];
        // Skip Background, custom layers, and layers still in the map
        if (
          layerId !== "Background" &&
          !state.isCustomLayer &&
          !currentMapLayerIds.has(layerId)
        ) {
          removedLayers.push(layerId);
        }
      });

      // Remove deleted layers from UI and state
      if (removedLayers.length > 0) {
        removedLayers.forEach((layerId) => {
          // Remove from state
          delete this.state.layerStates[layerId];

          // Remove from UI
          const itemEl = this.panel.querySelector(
            `[data-layer-id="${layerId}"]`,
          );
          if (itemEl) {
            itemEl.remove();
          }

          // Clean up style editor if open
          if (this.state.activeStyleEditor === layerId) {
            this.state.activeStyleEditor = null;
          }
          this.styleEditors.delete(layerId);
        });
      }

      // Add UI for new layers
      if (newLayers.length > 0) {
        newLayers.forEach((layerId) => {
          const layer = this.map.getLayer(layerId);
          if (!layer) return;

          const { visible: isVisible, opacity } = this.readLayerRowState(
            layerId,
            layer.type,
          );

          // Add to state
          this.state.layerStates[layerId] = {
            visible: isVisible,
            opacity: opacity,
            name: this.generateFriendlyName(layerId),
          };
          // Keep an explicit target-layer list in sync so the rebuilt panel
          // still renders this layer. An empty list means "show all", so it
          // must stay empty (pushing would start filtering out other layers
          // such as the Background group).
          if (
            this.targetLayers.length > 0 &&
            !this.targetLayers.includes(layerId)
          ) {
            this.targetLayers.push(layerId);
          }

          layersAdded = true;
        });
      }

      // Check for new/removed custom layers
      if (this.customLayerRegistry) {
        const customLayerIds = this.customLayerRegistry.getAllLayerIds();

        // Find new custom layers (skip ones explicitly removed by the user)
        customLayerIds.forEach((layerId) => {
          if (
            !this.state.layerStates[layerId] &&
            !this.removedCustomLayerIds.has(layerId)
          ) {
            const customState =
              this.customLayerRegistry!.getLayerState(layerId);
            if (customState) {
              this.state.layerStates[layerId] = {
                visible: customState.visible,
                opacity: customState.opacity,
                name: customState.name,
                isCustomLayer: true,
                customLayerType:
                  this.customLayerRegistry!.getSymbolType(layerId) || undefined,
              };
              // See note above: only extend a restricted (non-empty) list.
              if (
                this.targetLayers.length > 0 &&
                !this.targetLayers.includes(layerId)
              ) {
                this.targetLayers.push(layerId);
              }
              layersAdded = true;
            }
          }
        });

        // Find removed custom layers
        Object.keys(this.state.layerStates).forEach((layerId) => {
          const state = this.state.layerStates[layerId];
          if (state.isCustomLayer && !customLayerIds.includes(layerId)) {
            // Remove from state
            delete this.state.layerStates[layerId];

            // Remove from UI
            const itemEl = this.panel.querySelector(
              `[data-layer-id="${layerId}"]`,
            );
            if (itemEl) {
              itemEl.remove();
            }

            // Clean up style editor if open
            if (this.state.activeStyleEditor === layerId) {
              this.state.activeStyleEditor = null;
            }
            this.styleEditors.delete(layerId);
          }
        });
      }

      // Rebuild the panel so newly added layers are placed in the correct
      // stacking order (top of the panel = top-most layer) instead of being
      // appended below the Background group.
      if (layersAdded) {
        this.buildLayerItems();
      } else {
        this.pruneEmptyGroups();
      }
    } catch (error) {
      console.warn("Failed to check for new layers:", error);
    }
  }

  /**
   * Register a custom layer adapter dynamically.
   * This allows adding adapters after the LayerControl has been initialized.
   * @param adapter The custom layer adapter to register
   */
  registerCustomAdapter(adapter: CustomLayerAdapter): void {
    // Create registry if it doesn't exist
    if (!this.customLayerRegistry) {
      this.customLayerRegistry = new CustomLayerRegistry();
      // Subscribe to registry changes
      this.customLayerUnsubscribe = this.customLayerRegistry.onChange(
        (event, layerId) => {
          if (event === "add" && layerId) {
            this.removedCustomLayerIds.delete(layerId);
          }
          this.checkForNewLayers();
        },
      );
    }

    // Register the adapter
    this.customLayerRegistry.register(adapter);

    // Rebuild layer items to include the new adapter's layers
    if (this.panel) {
      this.checkForNewLayers();
    }
  }

  // ===== Context Menu Methods =====

  /**
   * Create context menu element
   */
  private createContextMenu(): HTMLDivElement {
    const menu = document.createElement("div");
    menu.className = "layer-control-context-menu";
    menu.style.display = "none";

    // Rename
    const renameItem = this.createContextMenuItem(
      this.labels.rename,
      "✏️",
      () => {
        if (this.state.contextMenu.targetLayerId) {
          this.startRenaming(this.state.contextMenu.targetLayerId);
        }
        this.hideContextMenu();
      },
    );

    // Zoom to layer
    const zoomItem = this.createContextMenuItem(
      this.labels.zoomToLayer,
      "🔍",
      () => {
        if (this.state.contextMenu.targetLayerId) {
          this.zoomToLayer(this.state.contextMenu.targetLayerId);
        }
        this.hideContextMenu();
      },
    );

    // Separator
    const sep1 = document.createElement("div");
    sep1.className = "context-menu-separator";

    // Move up
    const moveUpItem = this.createContextMenuItem(
      this.labels.moveUp,
      "↑",
      () => {
        if (this.state.contextMenu.targetLayerId) {
          this.moveLayerUp(this.state.contextMenu.targetLayerId);
        }
        this.hideContextMenu();
      },
    );

    // Move to top
    const moveTopItem = this.createContextMenuItem(
      this.labels.moveToTop,
      "⤒",
      () => {
        if (this.state.contextMenu.targetLayerId) {
          this.moveLayerToTop(this.state.contextMenu.targetLayerId);
        }
        this.hideContextMenu();
      },
    );

    // Move down
    const moveDownItem = this.createContextMenuItem(
      this.labels.moveDown,
      "↓",
      () => {
        if (this.state.contextMenu.targetLayerId) {
          this.moveLayerDown(this.state.contextMenu.targetLayerId);
        }
        this.hideContextMenu();
      },
    );

    // Move to bottom
    const moveBottomItem = this.createContextMenuItem(
      this.labels.moveToBottom,
      "⤓",
      () => {
        if (this.state.contextMenu.targetLayerId) {
          this.moveLayerToBottom(this.state.contextMenu.targetLayerId);
        }
        this.hideContextMenu();
      },
    );

    // Separator
    const sep2 = document.createElement("div");
    sep2.className = "context-menu-separator";

    // Remove layer
    const removeItem = this.createContextMenuItem(
      this.labels.removeLayer,
      "🗑️",
      () => {
        if (this.state.contextMenu.targetLayerId) {
          this.removeLayer(this.state.contextMenu.targetLayerId);
        }
        this.hideContextMenu();
      },
      true,
    );

    menu.appendChild(renameItem);
    menu.appendChild(zoomItem);
    menu.appendChild(sep1);
    menu.appendChild(moveUpItem);
    menu.appendChild(moveTopItem);
    menu.appendChild(moveDownItem);
    menu.appendChild(moveBottomItem);
    menu.appendChild(sep2);
    menu.appendChild(removeItem);

    return menu;
  }

  /**
   * Create a context menu item
   */
  private createContextMenuItem(
    label: string,
    icon: string,
    onClick: () => void,
    isDanger = false,
  ): HTMLDivElement {
    const item = document.createElement("div");
    item.className =
      "context-menu-item" + (isDanger ? " context-menu-item-danger" : "");

    const iconEl = document.createElement("span");
    iconEl.className = "context-menu-item-icon";
    iconEl.textContent = icon;

    const labelEl = document.createElement("span");
    labelEl.className = "context-menu-item-label";
    labelEl.textContent = label;

    item.appendChild(iconEl);
    item.appendChild(labelEl);

    item.addEventListener("click", (e) => {
      e.stopPropagation();
      onClick();
    });

    return item;
  }

  /**
   * Show context menu at position
   */
  private showContextMenu(layerId: string, x: number, y: number): void {
    if (!this.contextMenuEl) return;

    // Update state
    this.state.contextMenu = {
      visible: true,
      targetLayerId: layerId,
      x,
      y,
    };

    // Position the menu relative to the map container
    const mapRect = this.mapContainer.getBoundingClientRect();
    let menuX = x - mapRect.left;
    let menuY = y - mapRect.top;

    // Show menu to get dimensions
    this.contextMenuEl.style.display = "block";

    // Adjust if menu would go off screen
    const menuRect = this.contextMenuEl.getBoundingClientRect();
    if (menuX + menuRect.width > mapRect.width) {
      menuX = mapRect.width - menuRect.width - 5;
    }
    if (menuY + menuRect.height > mapRect.height) {
      menuY = mapRect.height - menuRect.height - 5;
    }

    this.contextMenuEl.style.left = `${menuX}px`;
    this.contextMenuEl.style.top = `${menuY}px`;
  }

  /**
   * Hide context menu
   */
  private hideContextMenu(): void {
    if (!this.contextMenuEl) return;

    this.state.contextMenu = {
      visible: false,
      targetLayerId: null,
      x: 0,
      y: 0,
    };

    this.contextMenuEl.style.display = "none";
  }

  /**
   * Start renaming a layer
   */
  private startRenaming(layerId: string): void {
    const itemEl = this.panel.querySelector(`[data-layer-id="${layerId}"]`);
    if (!itemEl) return;

    const nameEl = itemEl.querySelector(".layer-control-name");
    if (!nameEl) return;

    this.state.renamingLayerId = layerId;

    const currentName =
      this.state.customLayerNames.get(layerId) ||
      this.state.layerStates[layerId]?.name ||
      layerId;

    // Replace name span with input
    const input = document.createElement("input");
    input.type = "text";
    input.className = "layer-control-name-input";
    input.value = currentName;

    const finishRename = () => {
      const newName = input.value.trim() || currentName;
      const oldName = currentName;

      if (newName !== oldName) {
        this.state.customLayerNames.set(layerId, newName);
        if (this.state.layerStates[layerId]) {
          this.state.layerStates[layerId].name = newName;
        }
        this.onLayerRename?.(layerId, oldName, newName);
      }

      // Restore name span
      const newNameEl = document.createElement("span");
      newNameEl.className = "layer-control-name";
      newNameEl.textContent = newName;
      newNameEl.title = newName;
      input.replaceWith(newNameEl);

      this.state.renamingLayerId = null;
    };

    input.addEventListener("blur", finishRename);
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        finishRename();
      } else if (e.key === "Escape") {
        e.preventDefault();
        // Restore original name
        const newNameEl = document.createElement("span");
        newNameEl.className = "layer-control-name";
        newNameEl.textContent = currentName;
        newNameEl.title = currentName;
        input.replaceWith(newNameEl);
        this.state.renamingLayerId = null;
      }
    });

    nameEl.replaceWith(input);
    input.focus();
    input.select();
  }

  /**
   * Zoom to a layer's bounds
   */
  private zoomToLayer(layerId: string): void {
    // Check if it's a custom layer with getBounds support
    const layerState = this.state.layerStates[layerId];
    if (layerState?.isCustomLayer && this.customLayerRegistry) {
      const bounds = this.customLayerRegistry.getBounds(layerId);
      if (bounds) {
        this.map.fitBounds(bounds as [number, number, number, number], {
          padding: 50,
        });
        return;
      }
    }

    // For native MapLibre layers, try to get bounds from features
    const layer = this.map.getLayer(layerId);
    if (!layer) return;

    try {
      // First try querySourceFeatures for all features
      const sourceId = (layer as any).source;
      let features = sourceId ? this.map.querySourceFeatures(sourceId) : [];

      // If no source features, try rendered features
      if (features.length === 0) {
        features = this.map.queryRenderedFeatures({ layers: [layerId] });
      }

      if (features.length === 0) return;

      // Calculate bounds
      let minLng = Infinity,
        minLat = Infinity,
        maxLng = -Infinity,
        maxLat = -Infinity;

      features.forEach((feature) => {
        if (!feature.geometry) return;

        const processCoords = (coords: any) => {
          if (typeof coords[0] === "number") {
            const [lng, lat] = coords;
            minLng = Math.min(minLng, lng);
            minLat = Math.min(minLat, lat);
            maxLng = Math.max(maxLng, lng);
            maxLat = Math.max(maxLat, lat);
          } else {
            coords.forEach(processCoords);
          }
        };

        if (feature.geometry.type === "Point") {
          processCoords((feature.geometry as any).coordinates);
        } else if (
          feature.geometry.type === "LineString" ||
          feature.geometry.type === "MultiPoint"
        ) {
          (feature.geometry as any).coordinates.forEach(processCoords);
        } else if (
          feature.geometry.type === "Polygon" ||
          feature.geometry.type === "MultiLineString"
        ) {
          (feature.geometry as any).coordinates.forEach((ring: any) =>
            ring.forEach(processCoords),
          );
        } else if (feature.geometry.type === "MultiPolygon") {
          (feature.geometry as any).coordinates.forEach((polygon: any) =>
            polygon.forEach((ring: any) => ring.forEach(processCoords)),
          );
        }
      });

      if (
        minLng !== Infinity &&
        minLat !== Infinity &&
        maxLng !== -Infinity &&
        maxLat !== -Infinity
      ) {
        this.map.fitBounds(
          [
            [minLng, minLat],
            [maxLng, maxLat],
          ],
          { padding: 50 },
        );
      }
    } catch (error) {
      console.warn(`Failed to zoom to layer ${layerId}:`, error);
    }
  }

  /**
   * Get user layer IDs in current map order (top to bottom in UI = high z-index to low)
   * Includes both MapLibre layers and custom layers managed by adapters.
   */
  private getUserLayerIdsInMapOrder(): string[] {
    const style = this.map.getStyle();
    if (!style?.layers) return [];

    // Get map layers in their actual order (low index = rendered first/bottom)
    const mapLayerIds = style.layers.map((l) => l.id);
    const indexById = new Map(mapLayerIds.map((id, i) => [id, i]));

    // Filter to only user layers that are in our state
    const userLayerIds = Object.keys(this.state.layerStates).filter(
      (id) => id !== "Background",
    );
    const hint = this.layerOrderHint;
    if (hint) {
      const rank = new Map(hint.map((id, index) => [id, index]));
      const keyIndex = new Map(userLayerIds.map((id, index) => [id, index]));
      userLayerIds.sort(
        (a, b) =>
          (rank.get(a) ?? hint.length + keyIndex.get(a)!) -
          (rank.get(b) ?? hint.length + keyIndex.get(b)!),
      );
    }

    // Compute a representative z-position (map index) for every user layer so
    // that MapLibre layers and custom layers can be ordered together by their
    // actual stacking order. Custom layers (e.g. deck.gl / raster adapters)
    // often expose a logical ID that differs from the underlying style layer
    // IDs, so look those up through the adapter (getNativeLayerIds) and use the
    // top-most native layer's index.
    const resolvedIndexOf = (id: string): number | undefined => {
      const direct = indexById.get(id);
      if (direct !== undefined) return direct;

      const nativeIds = this.customLayerRegistry?.getNativeLayerIds(id);
      if (nativeIds && nativeIds.length > 0) {
        let best = -1;
        for (const nativeId of nativeIds) {
          const idx = indexById.get(nativeId);
          if (idx !== undefined && idx > best) best = idx;
        }
        if (best !== -1) return best;
      }
      return undefined;
    };

    // A custom layer with no native layer on the map yet (hidden or still
    // loading) keeps its slot in its adapter's list: it sits just above the
    // nearest resolved layer beneath it in that list, or just below the nearest
    // one above it. `offset` orders several unresolved layers sharing an
    // anchor. Adapter lists are read bottom-to-top (like style.layers) unless
    // their resolved layers show they run top-to-bottom. An adapter with no
    // resolved layer at all keeps its layers on top (Infinity), preserving
    // their relative insertion order.
    const anchors = new Map<string, { mapIndex: number; offset: number }>();
    for (const group of this.customLayerRegistry?.getLayerIdGroups() ?? []) {
      const resolved = group.map(resolvedIndexOf);
      const known = resolved.filter((idx): idx is number => idx !== undefined);
      if (known.length === 0) continue;
      const ids = known[0] > known[known.length - 1] ? [...group].reverse() : group;
      const indexes = ids === group ? resolved : [...resolved].reverse();
      ids.forEach((id, position) => {
        if (indexes[position] !== undefined) return;
        for (let below = position - 1; below >= 0; below--) {
          const idx = indexes[below];
          if (idx !== undefined) {
            anchors.set(id, { mapIndex: idx, offset: position - below });
            return;
          }
        }
        for (let above = position + 1; above < ids.length; above++) {
          const idx = indexes[above];
          if (idx !== undefined) {
            anchors.set(id, { mapIndex: idx, offset: position - above });
            return;
          }
        }
      });
    }

    const stackKeyOf = (id: string): { mapIndex: number; offset: number } => {
      const resolved = resolvedIndexOf(id);
      if (resolved !== undefined) return { mapIndex: resolved, offset: 0 };
      return anchors.get(id) ?? { mapIndex: Number.POSITIVE_INFINITY, offset: 0 };
    };

    // Sort by map index descending (high index = top of UI), then by offset
    // from an anchor, keeping the original insertion order as a stable
    // tiebreaker (notably for unresolved custom layers that all share an
    // Infinity index).
    return userLayerIds
      .map((id, insertionIndex) => ({
        id,
        insertionIndex,
        ...stackKeyOf(id),
      }))
      .sort((a, b) => {
        if (a.mapIndex !== b.mapIndex) return a.mapIndex > b.mapIndex ? -1 : 1;
        if (a.offset !== b.offset) return b.offset - a.offset;
        return a.insertionIndex - b.insertionIndex;
      })
      .map((entry) => entry.id);
  }

  /**
   * Check if a layer is a MapLibre layer (not a custom layer)
   */
  private isMapLibreLayer(layerId: string): boolean {
    return this.map.getLayer(layerId) !== undefined;
  }

  /**
   * Find the next MapLibre layer ID in a direction from a given index
   * @param layerIds Array of layer IDs
   * @param startIndex Index to start searching from
   * @param direction 1 for forward (toward bottom), -1 for backward (toward top)
   * @returns MapLibre layer ID or undefined if not found
   */
  private findNextMapLibreLayer(
    layerIds: string[],
    startIndex: number,
    direction: 1 | -1,
  ): string | undefined {
    for (
      let i = startIndex;
      direction === 1 ? i < layerIds.length : i >= 0;
      i += direction
    ) {
      if (this.isMapLibreLayer(layerIds[i])) {
        return layerIds[i];
      }
    }
    return undefined;
  }

  /**
   * Move a layer up in UI (higher rendering order = move to higher z-index)
   */
  private moveLayerUp(layerId: string): void {
    if (this.groupStates.size > 0) {
      this.moveLayerWithinGroup(layerId, "up");
      return;
    }

    const layerIds = this.getUserLayerIdsInMapOrder();
    const index = layerIds.indexOf(layerId);
    if (index <= 0) return; // Already at top or not found

    // Check if this is a custom layer
    const isCustom = this.state.layerStates[layerId]?.isCustomLayer;

    if (!isCustom && this.isMapLibreLayer(layerId)) {
      // For MapLibre layers, we need to move them in the map
      // UI: [0]=top, [1], [2], ... [n]=bottom
      // Map array: bottom to top (low index = low z-index)
      // moveLayer(id, beforeId) moves id to render BELOW beforeId

      try {
        // Find the MapLibre layer to move before (2 positions above if exists)
        // If moving to top, use undefined as beforeId
        const targetBeforeId =
          index >= 2
            ? this.findNextMapLibreLayer(layerIds, index - 2, -1)
            : undefined;
        this.map.moveLayer(layerId, targetBeforeId);
      } catch (e) {
        // Ignore errors
      }
    }

    // For custom layers, just update the internal order
    // Swap positions in the state
    const newLayerStates: { [key: string]: LayerState } = {};
    const orderedIds = [...layerIds];
    [orderedIds[index], orderedIds[index - 1]] = [
      orderedIds[index - 1],
      orderedIds[index],
    ];

    // Add Background first if it exists
    if (this.state.layerStates["Background"]) {
      newLayerStates["Background"] = this.state.layerStates["Background"];
    }
    orderedIds.forEach((id) => {
      if (this.state.layerStates[id]) {
        newLayerStates[id] = this.state.layerStates[id];
      }
    });
    this.state.layerStates = newLayerStates;

    // Rebuild UI
    this.buildLayerItems();
    // Report the order the move asked for. The map order would not show it
    // for a custom layer: those are left to the adapter to restack, so the
    // map still has the old order at this point.
    this.onLayerReorder?.(orderedIds);
  }

  /**
   * Move a layer to the top (highest rendering order)
   */
  private moveLayerToTop(layerId: string): void {
    if (this.groupStates.size > 0) {
      this.moveLayerWithinGroup(layerId, "top");
      return;
    }

    const layerIds = this.getUserLayerIdsInMapOrder();
    const index = layerIds.indexOf(layerId);
    if (index <= 0) return; // Already at top or not found

    // Check if this is a custom layer
    const isCustom = this.state.layerStates[layerId]?.isCustomLayer;

    if (!isCustom && this.isMapLibreLayer(layerId)) {
      // Move in MapLibre - no beforeId means move to top (highest z-index)
      try {
        this.map.moveLayer(layerId);
      } catch (e) {
        // Ignore errors
      }
    }

    // Update internal order - move to front
    const newLayerStates: { [key: string]: LayerState } = {};
    const orderedIds = [...layerIds];
    orderedIds.splice(index, 1);
    orderedIds.unshift(layerId);

    // Add Background first if it exists
    if (this.state.layerStates["Background"]) {
      newLayerStates["Background"] = this.state.layerStates["Background"];
    }
    orderedIds.forEach((id) => {
      if (this.state.layerStates[id]) {
        newLayerStates[id] = this.state.layerStates[id];
      }
    });
    this.state.layerStates = newLayerStates;

    // Rebuild UI
    this.buildLayerItems();
    // Report the order the move asked for. The map order would not show it
    // for a custom layer: those are left to the adapter to restack, so the
    // map still has the old order at this point.
    this.onLayerReorder?.(orderedIds);
  }

  /**
   * Move a layer down in UI (lower rendering order = move to lower z-index)
   */
  private moveLayerDown(layerId: string): void {
    if (this.groupStates.size > 0) {
      this.moveLayerWithinGroup(layerId, "down");
      return;
    }

    const layerIds = this.getUserLayerIdsInMapOrder();
    const index = layerIds.indexOf(layerId);
    if (index < 0 || index >= layerIds.length - 1) return; // Already at bottom or not found

    // Check if this is a custom layer
    const isCustom = this.state.layerStates[layerId]?.isCustomLayer;

    if (!isCustom && this.isMapLibreLayer(layerId)) {
      // The layer below in UI is at index + 1, which has lower z-index in map
      // To move our layer below it, we call moveLayer(layerId, belowLayerId)
      // This puts layerId just below belowLayerId in rendering order
      // Find the next MapLibre layer below
      const belowLayerId = this.findNextMapLibreLayer(layerIds, index + 1, 1);

      if (belowLayerId) {
        try {
          this.map.moveLayer(layerId, belowLayerId);
        } catch (e) {
          // Ignore errors
        }
      }
    }

    // Update internal order - swap positions
    const newLayerStates: { [key: string]: LayerState } = {};
    const orderedIds = [...layerIds];
    [orderedIds[index], orderedIds[index + 1]] = [
      orderedIds[index + 1],
      orderedIds[index],
    ];

    // Add Background first if it exists
    if (this.state.layerStates["Background"]) {
      newLayerStates["Background"] = this.state.layerStates["Background"];
    }
    orderedIds.forEach((id) => {
      if (this.state.layerStates[id]) {
        newLayerStates[id] = this.state.layerStates[id];
      }
    });
    this.state.layerStates = newLayerStates;

    // Rebuild UI
    this.buildLayerItems();
    // Report the order the move asked for. The map order would not show it
    // for a custom layer: those are left to the adapter to restack, so the
    // map still has the old order at this point.
    this.onLayerReorder?.(orderedIds);
  }

  /**
   * Move a layer to the bottom (lowest rendering order among user layers)
   */
  private moveLayerToBottom(layerId: string): void {
    if (this.groupStates.size > 0) {
      this.moveLayerWithinGroup(layerId, "bottom");
      return;
    }

    const layerIds = this.getUserLayerIdsInMapOrder();
    if (layerIds.length <= 1) return;

    const index = layerIds.indexOf(layerId);
    if (index < 0 || index === layerIds.length - 1) return; // Not found or already at bottom

    // Check if this is a custom layer
    const isCustom = this.state.layerStates[layerId]?.isCustomLayer;

    if (!isCustom && this.isMapLibreLayer(layerId)) {
      // The bottom layer in UI has the lowest z-index among user layers
      // Find the bottom-most MapLibre layer
      const bottomLayerId = this.findNextMapLibreLayer(
        layerIds,
        layerIds.length - 1,
        -1,
      );

      if (bottomLayerId && bottomLayerId !== layerId) {
        try {
          // Move this layer to be just below the current bottom layer
          this.map.moveLayer(layerId, bottomLayerId);
        } catch (e) {
          // Ignore errors
        }
      }
    }

    // Update internal order - move to end
    const newLayerStates: { [key: string]: LayerState } = {};
    const orderedIds = [...layerIds];
    orderedIds.splice(index, 1);
    orderedIds.push(layerId);

    // Add Background first if it exists
    if (this.state.layerStates["Background"]) {
      newLayerStates["Background"] = this.state.layerStates["Background"];
    }
    orderedIds.forEach((id) => {
      if (this.state.layerStates[id]) {
        newLayerStates[id] = this.state.layerStates[id];
      }
    });
    this.state.layerStates = newLayerStates;

    // Rebuild UI
    this.buildLayerItems();
    // Report the order the move asked for. The map order would not show it
    // for a custom layer: those are left to the adapter to restack, so the
    // map still has the old order at this point.
    this.onLayerReorder?.(orderedIds);
  }

  /**
   * Move a layer within its own group (or among the top-level rows), so the
   * context-menu moves never carry it out of its group. A nested group counts
   * as one block: moving up or down steps past the whole block.
   * @param layerId The layer ID
   * @param direction Where to move the layer within its group
   */
  private moveLayerWithinGroup(
    layerId: string,
    direction: "up" | "down" | "top" | "bottom",
  ): void {
    const order = this.getUserLayerIdsInMapOrder();
    const groupId = this.getLayerGroupIdOf(layerId);

    // Split the group's rows, top to bottom, into blocks: each direct layer is
    // a block of its own, and each nested group's layers form one block.
    const blocks: { key: string; ids: string[] }[] = [];
    for (const id of order) {
      const key = this.getChildKeyWithin(id, groupId);
      if (key === null) continue;
      const lastBlock = blocks[blocks.length - 1];
      if (lastBlock && lastBlock.key === key && key !== `layer:${id}`) {
        lastBlock.ids.push(id);
      } else {
        blocks.push({ key, ids: [id] });
      }
    }

    const position = blocks.findIndex((block) => block.key === `layer:${layerId}`);
    const last = blocks.length - 1;
    if (position < 0) return;
    if ((direction === "up" || direction === "top") && position === 0) return;
    if ((direction === "down" || direction === "bottom") && position === last) {
      return;
    }

    // Take the layer out and put it back just above (up/top) or just below
    // (down/bottom) the block it moves past.
    const above = direction === "up" || direction === "top";
    const block = {
      up: blocks[position - 1],
      top: blocks[0],
      down: blocks[position + 1],
      bottom: blocks[last],
    }[direction];
    const anchor = above ? block.ids[0] : block.ids[block.ids.length - 1];
    const next = order.filter((id) => id !== layerId);
    const anchorIndex = next.indexOf(anchor);
    next.splice(above ? anchorIndex : anchorIndex + 1, 0, layerId);

    const newLayerStates: { [key: string]: LayerState } = {};
    if (this.state.layerStates["Background"]) {
      newLayerStates["Background"] = this.state.layerStates["Background"];
    }
    next.forEach((id) => {
      if (this.state.layerStates[id]) {
        newLayerStates[id] = this.state.layerStates[id];
      }
    });
    this.state.layerStates = newLayerStates;

    this.applyLayerOrderToMap(next);
    this.buildLayerItems();
    this.onLayerReorder?.(next);
  }

  /**
   * Identify which row of a group a layer falls under: the layer itself when
   * it belongs to the group directly, or the nested group that holds it.
   * @param layerId The layer ID
   * @param groupId The group, or undefined for the panel's top level
   * @returns `layer:<id>` or `group:<id>`, or null when the layer is not
   *   inside the group at all
   */
  private getChildKeyWithin(
    layerId: string,
    groupId: string | undefined,
  ): string | null {
    let current = this.getLayerGroupIdOf(layerId);
    if (current === groupId) return `layer:${layerId}`;
    const visited = new Set<string>();
    while (current !== undefined && !visited.has(current)) {
      visited.add(current);
      const parentId = this.groupStates.get(current)?.parentId;
      const parent =
        parentId !== undefined && this.groupStates.has(parentId)
          ? parentId
          : undefined;
      if (parent === groupId) return `group:${current}`;
      current = parent;
    }
    return null;
  }

  /**
   * Show inline remove confirmation instead of browser confirm() dialog.
   * Works in Jupyter notebooks where native dialogs may not appear.
   */
  private showRemoveConfirmation(
    container: HTMLElement,
    onConfirm: () => void,
  ): void {
    // Remove any existing confirmation in this container
    const existing = container.querySelector(".layer-control-remove-confirm");
    if (existing) {
      existing.remove();
    }

    const confirmEl = document.createElement("div");
    confirmEl.className = "layer-control-remove-confirm";

    const message = document.createElement("div");
    message.className = "layer-control-remove-confirm-message";
    message.innerHTML = `
      <svg class="layer-control-remove-confirm-icon" viewBox="0 0 20 20" fill="currentColor">
        <path fill-rule="evenodd" d="M8.485 2.495c.673-1.167 2.357-1.167 3.03 0l6.28 10.875c.673 1.167-.17 2.625-1.516 2.625H3.72c-1.347 0-2.189-1.458-1.515-2.625L8.485 2.495zM10 5a.75.75 0 01.75.75v3.5a.75.75 0 01-1.5 0v-3.5A.75.75 0 0110 5zm0 9a1 1 0 100-2 1 1 0 000 2z" clip-rule="evenodd"/>
      </svg>
      <span></span>
    `;
    // Set as text so a translated string is never parsed as HTML.
    message.querySelector("span")!.textContent = this.labels.removeLayerConfirm;

    const buttons = document.createElement("div");
    buttons.className = "layer-control-remove-confirm-buttons";

    const cancelBtn = document.createElement("button");
    cancelBtn.className =
      "layer-control-remove-confirm-btn layer-control-remove-confirm-btn-cancel";
    cancelBtn.textContent = this.labels.cancel;
    cancelBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      confirmEl.remove();
    });

    const confirmBtn = document.createElement("button");
    confirmBtn.className =
      "layer-control-remove-confirm-btn layer-control-remove-confirm-btn-confirm";
    confirmBtn.textContent = this.labels.remove;
    confirmBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      confirmEl.remove();
      onConfirm();
    });

    buttons.appendChild(cancelBtn);
    buttons.appendChild(confirmBtn);

    confirmEl.appendChild(message);
    confirmEl.appendChild(buttons);

    container.appendChild(confirmEl);

    // Scroll the confirmation into view
    requestAnimationFrame(() => {
      confirmEl.scrollIntoView({ behavior: "smooth", block: "nearest" });
    });
  }

  /**
   * Remove a layer from the map
   */
  private removeLayer(layerId: string): void {
    // Prevent checkForNewLayers() from running during removal
    // (removing a layer triggers styledata events that could cause race conditions)
    this.state.isStyleOperationInProgress = true;

    const layerState = this.state.layerStates[layerId];

    // Handle custom layer removal
    if (layerState?.isCustomLayer && this.customLayerRegistry) {
      // Track this ID so checkForNewLayers() won't re-add it
      this.removedCustomLayerIds.add(layerId);

      // Hide the layer immediately as a visual fallback
      this.customLayerRegistry.setVisibility(layerId, false);

      // Let the adapter perform its own cleanup
      this.customLayerRegistry.removeLayer(layerId);
    }

    // Remove native MapLibre layer from the map
    try {
      const layer = this.map.getLayer(layerId);
      if (layer) {
        const sourceId = (layer as any).source;
        this.map.removeLayer(layerId);

        // Check if source is still used by other layers
        if (sourceId) {
          const style = this.map.getStyle();
          const sourceStillUsed = style?.layers?.some(
            (l) => (l as any).source === sourceId,
          );
          if (!sourceStillUsed) {
            try {
              this.map.removeSource(sourceId);
            } catch (e) {
              // Source might not exist or be in use
            }
          }
        }
      }
    } catch (error) {
      console.warn(`Failed to remove layer ${layerId}:`, error);
    }

    // Remove from state
    delete this.state.layerStates[layerId];
    this.state.customLayerNames.delete(layerId);

    // Remove from UI
    const itemEl = this.panel.querySelector(`[data-layer-id="${layerId}"]`);
    if (itemEl) {
      itemEl.remove();
    }
    this.pruneEmptyGroups();

    // Call callback
    this.onLayerRemove?.(layerId);

    // Clear flag after style events have settled
    setTimeout(() => {
      this.state.isStyleOperationInProgress = false;
    }, 200);
  }

  // ===== Drag and Drop Methods =====

  /**
   * Create drag handle element
   */
  private createDragHandle(layerId: string): HTMLDivElement {
    const handle = document.createElement("div");
    handle.className = "layer-control-drag-handle";
    handle.innerHTML = `<svg viewBox="0 0 16 16" fill="currentColor">
      <circle cx="5" cy="3" r="1.5"/>
      <circle cx="11" cy="3" r="1.5"/>
      <circle cx="5" cy="8" r="1.5"/>
      <circle cx="11" cy="8" r="1.5"/>
      <circle cx="5" cy="13" r="1.5"/>
      <circle cx="11" cy="13" r="1.5"/>
    </svg>`;
    handle.title = this.labels.dragToReorder;

    // Pointer events for dragging
    handle.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.startDrag(layerId, e);
    });

    return handle;
  }

  /**
   * Create a disabled drag handle for alignment (used for Background layer)
   */
  private createDisabledDragHandle(): HTMLDivElement {
    const handle = document.createElement("div");
    handle.className =
      "layer-control-drag-handle layer-control-drag-handle-disabled";
    handle.innerHTML = `<svg viewBox="0 0 16 16" fill="currentColor">
      <circle cx="5" cy="3" r="1.5"/>
      <circle cx="11" cy="3" r="1.5"/>
      <circle cx="5" cy="8" r="1.5"/>
      <circle cx="11" cy="8" r="1.5"/>
      <circle cx="5" cy="13" r="1.5"/>
      <circle cx="11" cy="13" r="1.5"/>
    </svg>`;
    return handle;
  }

  /**
   * Start dragging a layer
   */
  private startDrag(layerId: string, e: PointerEvent): void {
    const itemEl = this.panel.querySelector(
      `[data-layer-id="${layerId}"]`,
    ) as HTMLElement;
    if (!itemEl) return;

    // Get item rect before any modifications
    const rect = itemEl.getBoundingClientRect();

    // Set up drag state
    this.state.drag = {
      active: true,
      layerId,
      startY: e.clientY,
      currentY: e.clientY,
      placeholder: null,
      draggedElement: null,
    };

    // Add dragging class to panel
    this.panel.classList.add("dragging-active");

    // Hide original first (before creating clone to avoid visual jump)
    itemEl.classList.add("dragging");

    // Create placeholder at original position
    const placeholder = document.createElement("div");
    placeholder.className = "layer-control-drop-placeholder";
    placeholder.style.height = `${rect.height}px`;
    itemEl.parentNode?.insertBefore(placeholder, itemEl);
    this.state.drag.placeholder = placeholder;

    // Create floating clone
    const clone = itemEl.cloneNode(true) as HTMLElement;
    clone.classList.remove("dragging");
    clone.className = "layer-control-item layer-control-item-dragging";
    clone.style.width = `${rect.width}px`;
    clone.style.left = `${rect.left}px`;
    clone.style.top = `${rect.top}px`;
    document.body.appendChild(clone);
    this.state.drag.draggedElement = clone;

    // Set up move and end handlers on document
    const onMove = (moveE: PointerEvent) => this.onDragMove(moveE);
    const onEnd = (endE: PointerEvent) => {
      document.removeEventListener("pointermove", onMove);
      document.removeEventListener("pointerup", onEnd);
      document.removeEventListener("pointercancel", onEnd);
      this.endDrag(endE);
    };

    document.addEventListener("pointermove", onMove);
    document.addEventListener("pointerup", onEnd);
    document.addEventListener("pointercancel", onEnd);
  }

  /**
   * Handle drag move
   */
  private onDragMove(e: PointerEvent): void {
    if (!this.state.drag.active || !this.state.drag.draggedElement) return;

    const placeholder = this.state.drag.placeholder;
    if (!placeholder) return;

    // Move the floating element
    const deltaY = e.clientY - this.state.drag.startY;
    const clone = this.state.drag.draggedElement;
    const currentTop = parseFloat(clone.style.top) || 0;
    clone.style.top = `${currentTop + deltaY}px`;
    this.state.drag.startY = e.clientY;
    this.state.drag.currentY = e.clientY;

    // Get the rows the placeholder may move among: the dragged layer's own
    // siblings (they share the placeholder's parent element), whether layers
    // or nested groups, except the dragged item itself and Background. A drag
    // therefore never carries a layer into or out of a group; dropping on a
    // nested group places the layer above or below that whole group.
    const scope = placeholder.parentElement;
    const items = Array.from(scope?.children ?? []).filter(
      (item) =>
        (item.classList.contains("layer-control-item") ||
          item.classList.contains("layer-control-group")) &&
        !item.classList.contains("dragging") &&
        (item as HTMLElement).dataset.layerId !== "Background",
    ) as HTMLElement[];

    // Find which item we're hovering over
    for (const item of items) {
      const itemRect = item.getBoundingClientRect();

      // Check if cursor is within this item's vertical bounds
      if (e.clientY >= itemRect.top && e.clientY <= itemRect.bottom) {
        const itemMiddle = itemRect.top + itemRect.height / 2;

        if (e.clientY < itemMiddle) {
          // Insert placeholder before this item (if not already there)
          if (placeholder.nextSibling !== item) {
            item.parentNode?.insertBefore(placeholder, item);
          }
        } else {
          // Insert placeholder after this item (if not already there)
          if (placeholder.previousSibling !== item) {
            item.parentNode?.insertBefore(placeholder, item.nextSibling);
          }
        }
        break;
      }
    }
  }

  /**
   * End dragging
   */
  private endDrag(_e: PointerEvent): void {
    if (!this.state.drag.active) return;

    const layerId = this.state.drag.layerId;
    const placeholder = this.state.drag.placeholder;

    // Get the original item
    const itemEl = this.panel.querySelector(
      `[data-layer-id="${layerId}"]`,
    ) as HTMLElement;

    if (itemEl && placeholder) {
      // Move item to placeholder position
      placeholder.parentNode?.insertBefore(itemEl, placeholder);
      itemEl.classList.remove("dragging");
    }

    // Clean up
    this.cleanupDragState();

    // Update map layer order based on UI order
    this.applyUIOrderToMap();
  }

  /**
   * Clean up drag state
   */
  private cleanupDragState(): void {
    // Remove floating element
    if (this.state.drag.draggedElement) {
      this.state.drag.draggedElement.remove();
    }

    // Remove placeholder
    if (this.state.drag.placeholder) {
      this.state.drag.placeholder.remove();
    }

    // Remove dragging class from panel
    this.panel.classList.remove("dragging-active");

    // Remove dragging class from any items
    this.panel
      .querySelectorAll(".layer-control-item.dragging")
      .forEach((el) => {
        el.classList.remove("dragging");
      });

    // Reset drag state
    this.state.drag = {
      active: false,
      layerId: null,
      startY: 0,
      currentY: 0,
      placeholder: null,
      draggedElement: null,
    };
  }

  /**
   * Apply UI order to map layers
   */
  private applyUIOrderToMap(): void {
    // Get layer items in current UI order
    const items = this.panel.querySelectorAll(".layer-control-item");
    const uiLayerIds: string[] = [];

    items.forEach((item) => {
      const layerId = (item as HTMLElement).dataset.layerId;
      if (layerId && layerId !== "Background") {
        uiLayerIds.push(layerId);
      }
    });

    this.applyLayerOrderToMap(uiLayerIds);

    // Call callback
    this.onLayerReorder?.(uiLayerIds);
  }

  /**
   * Restack the map's MapLibre layers to match a panel order.
   * @param uiLayerIds User layer IDs top-to-bottom, as the panel lists them
   */
  private applyLayerOrderToMap(uiLayerIds: string[]): void {
    // Set flag to prevent checkForNewLayers from running during reordering
    // This prevents custom layers from being incorrectly deleted due to race conditions
    this.state.isStyleOperationInProgress = true;

    // uiLayerIds is the panel order top-to-bottom, where the top row is the
    // top-most layer (highest z-index, rendered last / on top). MapLibre's
    // moveLayer(id, beforeId) places `id` visually beneath `beforeId`, so
    // iterating from the top of the panel downward and anchoring each layer
    // beneath the previous one reproduces that stacking on the map: the first
    // item goes to the top, each subsequent item just below it.
    const style = this.map.getStyle();
    const mapLibreLayerIds = new Set(style?.layers?.map((l) => l.id) || []);

    for (let i = 0; i < uiLayerIds.length; i++) {
      const layerId = uiLayerIds[i];

      // Skip custom (non-MapLibre) layers; they are managed by their adapters.
      if (!mapLibreLayerIds.has(layerId)) {
        continue;
      }

      // Anchor beneath the nearest higher (already-placed) MapLibre layer,
      // skipping any custom layers between them.
      let beforeId: string | undefined = undefined;
      for (let j = i - 1; j >= 0; j--) {
        if (mapLibreLayerIds.has(uiLayerIds[j])) {
          beforeId = uiLayerIds[j];
          break;
        }
      }

      try {
        this.map.moveLayer(layerId, beforeId);
      } catch (e) {
        // Ignore errors
      }
    }

    // Clear flag after styledata events have settled
    // The 200ms delay accounts for the 100ms timeout in the styledata event handler
    setTimeout(() => {
      this.state.isStyleOperationInProgress = false;
    }, 200);
  }
}
