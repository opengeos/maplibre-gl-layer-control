import type { LayerControlLabelOverrides } from '../../src/index';

/**
 * Italian strings for the layer control. Pass them in the `labels` option;
 * any string left out keeps its English default.
 */
export const labelsIt: LayerControlLabelOverrides = {
  toggleButton: 'Controllo dei livelli',
  resizeHandle: 'Trascina per ridimensionare il pannello',
  panelTitle: 'Livelli',
  showAll: 'Mostra tutti',
  showAllTitle: 'Mostra tutti i livelli',
  hideAll: 'Nascondi tutti',
  hideAllTitle: 'Nascondi tutti i livelli',

  background: 'Sfondo',
  opacityTitle: (percent) => `Opacità: ${percent}%`,
  opacity: 'Opacità',
  layerGroup: 'Gruppo di livelli',
  expandGroup: 'Espandi il gruppo',
  collapseGroup: 'Comprimi il gruppo',
  expandGroupAriaLabel: (groupName) => `Espandi ${groupName}`,
  collapseGroupAriaLabel: (groupName) => `Comprimi ${groupName}`,
  layerType: (type) => `Tipo di livello: ${type}`,
  categorizedBy: (property, classCount) =>
    `Classificato per ${property} (${classCount} classi)`,
  showCategories: 'Mostra le classi',
  hideCategories: 'Nascondi le classi',
  showCategoriesAriaLabel: (layerName) => `Mostra le classi di ${layerName}`,
  hideCategoriesAriaLabel: (layerName) => `Nascondi le classi di ${layerName}`,
  backgroundSymbol: 'Livelli di sfondo',
  dragToReorder: 'Trascina per riordinare',

  backgroundDetails: 'Mostra i dettagli dei livelli di sfondo',
  backgroundDetailsAriaLabel: 'Mostra i controlli di visibilità dei livelli di sfondo',
  backgroundPanelTitle: 'Livelli di sfondo',
  close: 'Chiudi',
  onlyRendered: 'Solo nella vista',
  noRenderedLayers: 'Nessun livello disegnato nella vista attuale.',
  noBackgroundLayers: 'Nessun livello di sfondo trovato.',
  savedConfigurations: 'Configurazioni salvate',
  selectConfiguration: 'Scegli una configurazione…',
  noSavedConfigurations: 'Nessuna configurazione salvata',
  apply: 'Applica',
  applyTitle: 'Applica la configurazione scelta',
  delete: 'Elimina',
  deleteTitle: 'Elimina la configurazione scelta',
  configurationNamePlaceholder: 'Nome della configurazione…',
  save: 'Salva',
  saveTitle: 'Salva la visibilità attuale come configurazione',

  layerInfoButton: 'Informazioni sul livello (stile non modificabile)',
  layerInfoAriaLabel: (layerId) => `Informazioni sul livello ${layerId}`,
  editStyleButton: 'Modifica lo stile del livello',
  editStyleAriaLabel: (layerId) => `Modifica lo stile di ${layerId}`,
  layerInfoTitle: 'Informazioni sul livello',
  customLayerInfo:
    "Questo è un livello personalizzato: il suo stile non si può modificare. Usa la casella di visibilità e il cursore dell'opacità per gestirlo.",
  editStyleTitle: 'Modifica lo stile',
  resetStyle: 'Ripristina lo stile',
  removeLayer: 'Rimuovi il livello',
  removeLayerTitle: 'Rimuovi il livello dalla mappa',
  layerTypeNames: {
    fill: 'Riempimento',
    line: 'Linea',
    circle: 'Cerchio',
    symbol: 'Simbolo',
    raster: 'Raster',
  },
  styleControlsNotImplemented: (layerType) =>
    `I controlli di stile per i livelli ${layerType} non sono ancora disponibili.`,
  layerTypeBadges: {
    background: 'sfondo',
    fill: 'riempimento',
    line: 'linea',
    symbol: 'simbolo',
    circle: 'cerchio',
    raster: 'raster',
    'fill-extrusion': 'estrusione',
    heatmap: 'densità',
    hillshade: 'ombreggiatura',
    'color-relief': 'rilievo a colori',
  },
  styleProperties: {
    'fill-color': 'Colore di riempimento',
    'fill-opacity': 'Opacità del riempimento',
    'fill-outline-color': 'Colore del contorno',
    'line-color': 'Colore della linea',
    'line-width': 'Spessore della linea',
    'line-opacity': 'Opacità della linea',
    'line-blur': 'Sfocatura della linea',
    'circle-color': 'Colore del cerchio',
    'circle-radius': 'Raggio',
    'circle-opacity': 'Opacità',
    'circle-stroke-color': 'Colore del bordo',
    'circle-stroke-width': 'Spessore del bordo',
    'raster-opacity': 'Opacità',
    'raster-brightness-min': 'Luminosità minima',
    'raster-brightness-max': 'Luminosità massima',
    'raster-saturation': 'Saturazione',
    'raster-contrast': 'Contrasto',
    'raster-hue-rotate': 'Rotazione della tinta',
    'text-color': 'Colore del testo',
    'text-opacity': 'Opacità del testo',
    'icon-opacity': 'Opacità delle icone',
  },
  editExactValueTitle: (propertyLabel) =>
    `Clicca per scrivere il valore esatto: ${propertyLabel.toLowerCase()}`,
  editValueAriaLabel: (propertyLabel) => `Modifica: ${propertyLabel.toLowerCase()}`,
  expressionNotEditable: (propertyLabel) =>
    `${propertyLabel}: usa un'espressione basata sui dati, che l'editor non può modificare. Il valore mostrato è indicativo.`,
  inheritsExpression: (ownerLabel) =>
    `Eredita ${ownerLabel.toLowerCase()}, che usa un'espressione basata sui dati non modificabile dall'editor. Il valore mostrato è indicativo.`,
  outlineNeedsAntialias:
    "Il colore del contorno richiede l'antialiasing del riempimento, disattivato per questo livello.",
  outlineWithFillPattern:
    'Il colore del contorno non ha effetto mentre è impostato un motivo di riempimento.',
  lineColorWithLinePattern:
    'Il colore della linea non ha effetto mentre è impostato un motivo della linea.',
  needsTextField: 'Serve un text-field: questo livello non ha testo da modificare.',
  needsIconImage: 'Serve un icon-image: questo livello non ha icone da modificare.',

  fillPattern: 'Motivo di riempimento',
  fillPatternAriaLabel: 'Motivo di riempimento',
  patternCurrentMultiple: 'Attuale: più motivi',
  patternCurrentNone: 'Attuale: nessuno (riempimento pieno)',
  patternCurrentNotLoaded: (patternName) =>
    `Attuale: ${patternName} (immagine non caricata)`,
  patternCurrent: (patternName) => `Attuale: ${patternName}`,
  patternCurrentExpression:
    'Attuale: espressione basata sui dati. Scegli un motivo o "Nessuno" per sostituirla',
  patternNone: 'Nessuno (riempimento pieno)',
  patternOptionNotLoaded: (patternName) => `${patternName} (non caricato)`,
  noImagesInStyle: 'Nessuna immagine caricata nello stile della mappa.',
  patternMixedNonSdf:
    "I livelli del gruppo usano motivi diversi. Il colore di riempimento è disattivato perché almeno uno usa un motivo non SDF. L'opzione scelta vale per tutti.",
  patternMixed:
    "I livelli del gruppo usano motivi diversi. L'opzione scelta vale per tutti.",
  patternNotLoaded:
    "Questa immagine non è caricata nella mappa. Il livello non cambia finché non scegli un'altra opzione.",
  patternSdf:
    'Motivo SDF: il colore di riempimento ricolora questo motivo solo per questo livello.',
  patternOwnColors:
    'Questo motivo mantiene i propri colori: il colore di riempimento è disattivato finché è selezionato.',

  rename: 'Rinomina',
  zoomToLayer: 'Zoom sul livello',
  moveUp: 'Sposta su',
  moveToTop: 'Porta in cima',
  moveDown: 'Sposta giù',
  moveToBottom: 'Porta in fondo',
  removeLayerConfirm: 'Rimuovere questo livello?',
  cancel: 'Annulla',
  remove: 'Rimuovi',
};
