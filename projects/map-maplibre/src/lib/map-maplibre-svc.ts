import { Service } from '@angular/core';
import {
  Layer as ukisLayer, TFiltertypesUncap, TFiltertypes,
} from '@dlr-eoc/services-layers';
import { Map as glMap, StyleSpecification, StyleLayer } from 'maplibre-gl';
import { BehaviorSubject } from 'rxjs';
import { LayerSourceSpecification, SourceIdSpecification, UKIS_METADATA } from './maplibre.helpers';
import { createLayer, layerIsSupported, updateSource, updateStyleLayerProperties } from './maplibre-layers.helpers';
import { WebMercator, WGS84 } from '@dlr-eoc/services-map-state';

type Tgroupfiltertype = TFiltertypesUncap | TFiltertypes;

@Service()
export class MapMaplibreService {

  readonly FILTER_TYPE_KEY = 'filtertype' as const;
  readonly ID_KEY = 'id' as const;
  readonly TITLE_KEY = 'title' as const;
  WebMercator = WebMercator
  WGS84 = WGS84

  public map = new BehaviorSubject<glMap | null>(null);
  constructor() { }

  /**
   * This function resets/adds all layers in the StyleSpecification of a filtertype with the new UKIS-Layers
   */
  public setUkisLayers(layers: Array<ukisLayer>, filtertype: Tgroupfiltertype, map: glMap) {
    const lowerType = filtertype.toLowerCase() as Tgroupfiltertype;
    const tempLayers: (LayerSourceSpecification | StyleSpecification)[] = [];
    const currentStyle = map.getStyle();
    const layerIds = new Set(currentStyle.layers.map(layer => layer.id));
    const styleLayerIdsByOwner = new Map<string, string>();
    currentStyle.layers.forEach(layer => {
      const metadata = layer.metadata as Record<string, unknown> | undefined;
      const ownerId = metadata?.[UKIS_METADATA.layerID];
      if (typeof ownerId === 'string') {
        const styleLayerId = metadata?.[UKIS_METADATA.styleLayerID];
        styleLayerIdsByOwner.set(`${ownerId}\0${typeof styleLayerId === 'string' ? styleLayerId : layer.id}`, layer.id);
      }
    });
    const sourceRegistry: SourceIdSpecification = { ...currentStyle.sources };

    if (layers.length < 1 && lowerType !== 'baselayers') {
      // console.log('empty array set - remove layers of the type', layers);
      // this.removeAllLayers(lowerType);
    } else {
      layers.forEach((newLayer) => {
        const layerStyleSpec = this.createLayer(newLayer);
        if (layerStyleSpec) {

          if ('version' in layerStyleSpec) { /** StyleSpecification */
            /**
             *  TODO: merge styles in current style 
             *  - version: number
             *  - name: string
             *  - glyphs: string: 
             *  - layers: Array<>
             *  - sources: Object<>
             *  - sprite ?: string | "An array of `{id: 'my-sprite', url: 'https://example.com/sprite'}
             *  - metadata ?: Object
             *  - id ?: string
             */

            this.assertCompatibleStyleGlobals(layerStyleSpec, currentStyle, newLayer.id);
            const styleSpecification = this.namespaceStyleSpecification(
              layerStyleSpec,
              newLayer.id,
              layerIds,
              styleLayerIdsByOwner,
              sourceRegistry
            );
            const existingLayers = styleSpecification.layers
              .map(layer => map.getLayer(layer.id))
              .filter((layer): layer is StyleLayer => Boolean(layer));
            const missingLayers = styleSpecification.layers.filter(layer => !map.getLayer(layer.id));
            if (existingLayers.length) {
              this.updateMlLayers(existingLayers, newLayer, map);
            }
            if (missingLayers.length) {
              tempLayers.push({ ...styleSpecification, layers: missingLayers });
            }

            // TODO: how to handle glyphs, sprite, terrain...  
            // const style = map.getStyle();
            // style.glyphs =  layer.glyphs
            // style.sprite = layer.sprite
            // style.terrain = layer.terrain

            // TODO: check if sources are the same ?? - reuse

          } else if ('sources' in layerStyleSpec && 'layers' in layerStyleSpec) { /** LayerSourceSpecification */

            const existingLayers = layerStyleSpec.layers
              .map(layer => map.getLayer(layer.id))
              .filter((layer): layer is StyleLayer => Boolean(layer));
            const missingLayers = layerStyleSpec.layers.filter(layer => !map.getLayer(layer.id));
            if (existingLayers.length) {
              this.updateMlLayers(existingLayers, newLayer, map);
            }
            if (missingLayers.length) {
              tempLayers.push({ ...layerStyleSpec, layers: missingLayers });
            }
          }
        }
      });
    }

    if (tempLayers.length > 0) {
      this.setLayers(tempLayers, map);
      const newTempLayer: { filtertype: Tgroupfiltertype, layers: (LayerSourceSpecification | StyleSpecification)[] } = {
        filtertype: lowerType, layers: tempLayers
      };
      (map.style.stylesheet.metadata as any)[`ukis:${filtertype}IDs`] = layers.map(l => l.id);
      return newTempLayer;
    } else {
      return null;
    }
  }


  /**
   * Get all maplibre layers from the style with groupfiltertype
   * 
   * see addUkisLayerMetadata
   * 
   * @returns layerSpecifications and styleLayers
   */
  public getLayers(filtertype: Tgroupfiltertype, map: glMap) {
    const style = map.getStyle();
    const layerSpecifications = style.layers.filter(l => (l.metadata as any)[UKIS_METADATA.filtertype] === filtertype);
    const styleLayers = layerSpecifications.map(ls => map.getLayer(ls.id)) as StyleLayer[]; //Temp fix of : Property ... of exported class expression may not be private or protected

    return {
      layerSpecifications,
      styleLayers
    }
  }

  /**
   * Get all maplibre layers from one ukis layer
   * 
   * see addUkisLayerMetadata
   * 
   * @param id id of the ukis layer 
   * @returns layerSpecifications and styleLayers
   */
  public getLayersForId(id: string, filtertype: Tgroupfiltertype, map: glMap) {
    const alllayers = this.getLayers(filtertype, map);
    const layerSpecifications = alllayers.layerSpecifications.filter(l => (l.metadata as any)[UKIS_METADATA.layerID] === id);
    if (layerSpecifications.length) {
      const styleLayers = layerSpecifications.map(ls => map.getLayer(ls.id)) as StyleLayer[]; //Temp fix of : Property ... of exported class expression may not be private or protected
      return {
        layerSpecifications,
        styleLayers
      };
    } else {
      return null;
    }
  }


  /**
   * Add layers and sources from LayerSourceSpecification | StyleSpecification if they are not already on the map.
   */
  public setLayers(layers: (LayerSourceSpecification | StyleSpecification)[], map: glMap) {
    const registeredSources: SourceIdSpecification = { ...map.getStyle().sources };
    layers.forEach(layersAndSources => {
      /* Check if StyleSpecification or LayerSourceSpecification
       * We do not use map.setStyle because we want to merge all the styles.
       */
      if ('sources' in layersAndSources && 'layers' in layersAndSources) {  /** StyleSpecification or LayerSourceSpecification */
        let firstNonBackgroundId = map.getStyle().layers.find(layer => layer.type !== 'background')?.id;
        layersAndSources.layers.forEach(layerSpec => {
          if (layerSpec.type !== 'background') {
            if (map.getLayer(layerSpec.id)) {
              throw new Error(`Cannot merge layer "${layerSpec.id}": a layer with that ID already exists.`);
            }

            const sourceId = typeof layerSpec.source === 'object' ? layerSpec.id : layerSpec.source;
            const sourceDefinition = layersAndSources.sources[sourceId];
            const existingSource = registeredSources[sourceId];
            if (existingSource) {
              if (!sourceSpecificationsEqual(existingSource, sourceDefinition)) {
                throw new Error(`Cannot merge layer "${layerSpec.id}": source "${sourceId}" already exists with a different definition.`);
              }
            } else if (sourceDefinition) {
              map.addSource(sourceId, sourceDefinition);
              registeredSources[sourceId] = sourceDefinition;
            } else {
              throw new Error(`Cannot add layer "${layerSpec.id}": source "${sourceId}" is missing from its style specification.`);
            }

            map.addLayer(layerSpec);
            if (!firstNonBackgroundId) {
              firstNonBackgroundId = layerSpec.id;
            }
          } else {
            if (map.getLayer(layerSpec.id)) {
              throw new Error(`Cannot merge background layer "${layerSpec.id}": a layer with that ID already exists.`);
            }
            map.addLayer(layerSpec, firstNonBackgroundId);
          }
        });
      }
    });

    return layers;
  }

  private assertCompatibleStyleGlobals(style: StyleSpecification, baseStyle: StyleSpecification, ownerId: string): void {
    if (style.version !== baseStyle.version) {
      throw new Error(`Cannot merge style for layer "${ownerId}": style version ${style.version} does not match the map style version ${baseStyle.version}.`);
    }

    for (const property of ['sprite', 'glyphs'] as const) {
      const incomingValue = style[property];
      if (incomingValue !== undefined && !styleValuesEqual(incomingValue, baseStyle[property])) {
        throw new Error(`Cannot merge style for layer "${ownerId}": "${property}" must match the map's base style.`);
      }
    }
  }

  private namespaceStyleSpecification(
    style: StyleSpecification,
    ownerId: string,
    layerIds: Set<string>,
    styleLayerIdsByOwner: Map<string, string>,
    sourceRegistry: SourceIdSpecification
  ): StyleSpecification {
    const sources: SourceIdSpecification = {};
    const sourceIdMap = new Map<string, string>();

    Object.entries(style.sources).forEach(([sourceId, sourceDefinition]) => {
      const ownerSourceId = `${ownerId}:${sourceId}`;
      const ownerSource = sourceRegistry[ownerSourceId];
      const existingSource = sourceRegistry[sourceId];
      let targetSourceId: string;

      if (ownerSource && sourceSpecificationsEqual(ownerSource, sourceDefinition)) {
        targetSourceId = ownerSourceId;
      } else if (existingSource && sourceSpecificationsEqual(existingSource, sourceDefinition)) {
        targetSourceId = sourceId;
      } else if (!existingSource && !ownerSource) {
        targetSourceId = sourceId;
      } else {
        targetSourceId = ownerSourceId;
        let suffix = 1;
        while (sourceRegistry[targetSourceId] && !sourceSpecificationsEqual(sourceRegistry[targetSourceId], sourceDefinition)) {
          targetSourceId = `${ownerSourceId}:${suffix++}`;
        }
      }

      sourceIdMap.set(sourceId, targetSourceId);
      sourceRegistry[targetSourceId] = sourceDefinition;
      sources[targetSourceId] = sourceDefinition;
    });

    const layers = style.layers.map(layer => {
      const ownerLayerKey = `${ownerId}\0${layer.id}`;
      let targetLayerId = styleLayerIdsByOwner.get(ownerLayerKey);
      if (!targetLayerId) {
        targetLayerId = layer.id;
        if (layerIds.has(targetLayerId)) {
          const namespacedId = `${ownerId}:${layer.id}`;
          targetLayerId = namespacedId;
          let suffix = 1;
          while (layerIds.has(targetLayerId)) {
            targetLayerId = `${namespacedId}:${suffix++}`;
          }
        }
      }
      layerIds.add(targetLayerId);
      styleLayerIdsByOwner.set(ownerLayerKey, targetLayerId);

      const metadata = {
        ...(layer.metadata as Record<string, unknown> | undefined),
        [UKIS_METADATA.layerID]: ownerId,
        [UKIS_METADATA.styleLayerID]: layer.id
      };
      if (layer.type === 'background') {
        return { ...layer, id: targetLayerId, metadata };
      }
      return {
        ...layer,
        id: targetLayerId,
        source: typeof layer.source === 'string' ? sourceIdMap.get(layer.source) ?? layer.source : layer.source,
        metadata
      };
    });

    return { ...style, sources, layers };
  }

  /**
   * TODO: If layersSvc supports retrieving changes from single layers, only the changed elements should be updated. 
   */
  public updateMlLayer(mllayer: StyleLayer, layer: ukisLayer, map: glMap) {
    this.updateMlLayers([mllayer], layer, map);
  }

  public updateMlLayers(mllayers: StyleLayer[], layer: ukisLayer, map: glMap) {
    const newLayerSpecification = this.createLayer(layer);
    if (!newLayerSpecification) {
      return;
    }

    const updatedSources = new Set<string>();
    mllayers.forEach(mllayer => {
      if ('source' in mllayer && typeof mllayer.source === 'string' && !updatedSources.has(mllayer.source)) {
        this.updateLayerParamsAndSource(map, mllayer, layer, newLayerSpecification);
        updatedSources.add(mllayer.source);
      }
    });

    const newStyleLayers = new Map(newLayerSpecification.layers.map(styleLayer => [styleLayer.id, styleLayer]));
    mllayers.forEach(mllayer => {
      const currentLayer = map.getLayer(mllayer.id) as StyleLayer | undefined;
      if (!currentLayer) {
        return;
      }
      const styleLayerId = (mllayer.metadata as Record<string, unknown> | undefined)?.[UKIS_METADATA.styleLayerID];
      const newStyleLayer = newStyleLayers.get(typeof styleLayerId === 'string' ? styleLayerId : mllayer.id);
      if (newStyleLayer) {
        updateStyleLayerProperties(map, currentLayer, layer, newStyleLayer);
      }
    });
  }

  private updateLayerParamsAndSource(
    map: glMap,
    mllayer: StyleLayer,
    layer: ukisLayer,
    layerSpecification: LayerSourceSpecification | StyleSpecification
  ) {
    /**
     * update map layer parameters and source
     * - map.setLayoutProperty() > Visibility
     * - map.setPaintProperty() > Opacity
     * - map.moveLayer(layer.id, layerBeforeId) > index
     * 
     * - map.setFilter()
     * - map.setLayerZoomRange()
     */
    if (['wms', 'wmts', 'tms', 'wfs', 'geojson', 'custom'].includes(layer.type)) {
      const oldSource = map.getSource(mllayer.source);
      if (oldSource) {
        updateSource(map, layer, oldSource, layerSpecification);
      }
    }
  }

  public createLayer = createLayer;
  public layerIsSupported = layerIsSupported;
}

function sourceSpecificationsEqual(a: unknown, b: unknown): boolean {
  return styleValuesEqual(a, b);
}

function styleValuesEqual(a: unknown, b: unknown): boolean {
  return stableStringify(a) === stableStringify(b);
}

function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value) ?? String(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map(stableStringify).join(',')}]`;
  }
  const entries = Object.entries(value as Record<string, unknown>)
    .sort(([keyA], [keyB]) => keyA.localeCompare(keyB));
  return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${stableStringify(item)}`).join(',')}}`;
}


