import {
    CircleLayerSpecification, FillLayerSpecification, GeoJSONSourceSpecification, LayerSpecification, Map as glMap,
    LineLayerSpecification, RasterLayerSpecification, RasterSourceSpecification, SourceSpecification, StyleSpecification, SymbolLayerSpecification, StyleLayer, VectorSourceSpecification, Source, FilterSpecification, DataDrivenPropertyValueSpecification,
    MapGeoJSONFeature
} from "maplibre-gl";
import {
    RasterLayer as ukisRasterLayer, WmsLayer as ukisWmsLayer,
    WmtsLayer as ukisWmtsLayer, VectorLayer as ukisVectorLayer, CustomLayer as ukisCustomLayer, Layer as ukisLayer, StackedLayer, XyzLayertype, WmsLayertype, WmtsLayertype, TmsLayertype, GeojsonLayertype, KmlLayertype, WfsLayertype, CustomLayertype, StackedLayertype, TFiltertypes
} from '@dlr-eoc/services-layers';
import { LayerSourceSpecification, SourceIdSpecification, UKIS_METADATA, getAllLayers, getOpacityPaintProperty, getLayerbeforeId, addUkisLayerMetadata, IukisMetadata } from "./maplibre.helpers";
import { propsEqual, clone } from '@dlr-eoc/utilities';
import type GeoJSON from 'geojson';

export function createGetMapUrl(l: ukisWmsLayer) {
    const baseurl = l.url;
    const properties = l.params;
    //set defaults
    if (!properties?.FORMAT) {
        properties.FORMAT = 'image/png';
    }
    if (!properties?.VERSION) {
        properties.VERSION = '1.1.1';
    }
    if (!properties?.TRANSPARENT) {
        properties.TRANSPARENT = true;
    }
    if (!properties?.['WIDTH']) {
        properties['WIDTH'] = l.tileSize || 256;
    }
    if (!properties?.['HEIGHT']) {
        properties['HEIGHT'] = l.tileSize || 256;
    }
    let url = `${baseurl}?bbox={bbox-epsg-3857}&request=GetMap&service=WMS&srs=EPSG:3857`;
    Object.entries(properties).forEach(([key, value]) => {
        url += `&${key}=${value}`;
    });
    return url;
}

export function createGetTileUrl(l: ukisWmtsLayer) {
    const baseurl = l.url;
    const properties = l.params;
    let matrix = 'EPSG:3857'; //default epsg for maplibre
    let tileMatrixPrefix = matrix;

    if (properties.matrixSetOptions) {
        matrix = properties.matrixSetOptions.matrixSet;

        if ('tileMatrixPrefix' in properties.matrixSetOptions && properties.matrixSetOptions.tileMatrixPrefix) {
            tileMatrixPrefix = properties.matrixSetOptions.tileMatrixPrefix;
        }
    }

    // https://github1s.com/openlayers/openlayers/blob/HEAD/src/ol/source/WMTS.js#L70-L71

    // https://tiles.geoservice.dlr.de/service/wmts?layer=eoc%3Abasemap&style=_empty&tilematrixset=EPSG%3A3857&Service=WMTS&Request=GetTile&Version=1.0.0&Format=image%2Fpng&TileMatrix=EPSG%3A3857%3A5&TileCol=18&TileRow=11
    // bbox={bbox-epsg-3857}&ratio={ratio}&quadkey={quadkey}&z={z}&x={x}&y={y}
    let url = `${baseurl}?layer=${properties?.layer}&style=${properties.style}&tilematrixset=${matrix}&service=WMTS&version=${properties?.version || '1.0.0'}&request=GetTile&TileMatrix=${tileMatrixPrefix}:{z}&TileCol={x}&TileRow={y}&format=${properties?.format || 'image/png'}`;
    if (properties.time) {
        url += `&time=${properties.time}`
    }
    return url;
}

function returnSourcesAndLayers(l: ukisLayer, source: SourceSpecification | KmlSourceSpecification, layers: LayerSpecification[]) {
    const sources: SourceIdSpecification = {};
    sources[l.id] = source as SourceSpecification;

    return {
        sources,
        layers
    } as LayerSourceSpecification;
}


export function layerIsSupported(layer: ukisLayer) {
    const supportedLayers = [XyzLayertype, WmsLayertype, WmtsLayertype, TmsLayertype, GeojsonLayertype, CustomLayertype, WfsLayertype, KmlLayertype, StackedLayertype];
    const supported = supportedLayers.includes(layer.type);
    if (!supported) {
        console.warn(`layer of type ${layer.type} is not supported!`)
    }
    return supported;
}

/**
 * This function is used as the basis for all layers.
 * Wms | Xyz | Wmts | Geojson | Wfs | Kml
 */
export function createBaseLayer<T>(l: ukisRasterLayer | ukisVectorLayer) {
    const source: VectorSourceSpecification | RasterSourceSpecification | GeoJSONSourceSpecification | KmlSourceSpecification = {} as any;
    const layer: FillLayerSpecification | LineLayerSpecification | SymbolLayerSpecification | CircleLayerSpecification | RasterLayerSpecification = {} as any;

    if (l instanceof ukisVectorLayer) {
        source.type = 'vector';

        if (l.type === 'geojson' || l.type === 'wfs') {
            source.type = 'geojson';
            (source as GeoJSONSourceSpecification).data = l.data || { type: 'FeatureCollection', features: [] };
        } else if (l.type === 'kml') {
            source.type = 'kml';
            (source as KmlSourceSpecification).data = l.data || { type: 'FeatureCollection', features: [] };
        }

        if (source.type === 'kml' || source.type === 'geojson') {
            if (l.data) {
                source.data = l.data;
            } else if (l.url) {
                source.data = l.url;
            }

            if (l.cluster) {
                source.cluster = true;
                if (typeof l.cluster !== 'boolean') {
                    if (l.cluster?.['clusterRadius'] || l.cluster['distance']) source.clusterRadius = l.cluster['clusterRadius'] | l.cluster['distance'];
                    if (l.cluster?.['clusterMaxZoom']) source.clusterMaxZoom = l.cluster['clusterMaxZoom'];
                    if (l.cluster?.['clusterMinPoints']) source.clusterMinPoints = l.cluster['clusterMinPoints'];
                    if (l.cluster?.['clusterProperties']) source.clusterProperties = l.cluster['clusterProperties'];
                }
            }
        }

        if (l.bbox && source.type === 'vector') {
            source.bounds = l.bbox as any;
        }

    } else if (l instanceof ukisRasterLayer) {
        source.type = 'raster';
        if (l.bbox && source.type === 'raster') {
            source.bounds = l.bbox as any;
        }
    }

    if (l.attribution) {
        source.attribution = l.attribution;
    }

    if (source.type === 'raster' && l instanceof ukisRasterLayer) {
        if (l.tileSize) { source.tileSize = l.tileSize; }
        else { source.tileSize = 256; }
    }

    layer.id = l.id;
    layer.type = 'raster';
    layer.source = l.id;
    layer.paint = {
        'raster-opacity': l.opacity
    };
    layer.layout = {
        visibility: (l.visible) ? 'visible' : 'none'
    };
    layer.metadata = addUkisLayerMetadata(l);

    if (l.maxZoom || l.maxZoom === 0) { layer.maxzoom = l.maxZoom; }
    if (l.minZoom || l.minZoom === 0) { layer.minzoom = l.minZoom; }

    return {
        source: source as T,
        layer
    }
}

export function createWmsLayer(l: ukisWmsLayer) {
    const { source, layer } = createBaseLayer<RasterSourceSpecification>(l);
    source.tiles = (l.subdomains) ? l.subdomains.map(s => {
        l.url = l.url.replace('{s}', s);
        return createGetMapUrl(l);
    }) : [createGetMapUrl(l)];
    return returnSourcesAndLayers(l, source, [layer]);
}

export function createXyzLayer(l: ukisRasterLayer) {
    const { source, layer } = createBaseLayer<RasterSourceSpecification>(l);
    source.tiles = (l.subdomains) ? l.subdomains.map(s => l.url.replace('{s}', s)) : [l.url];
    source.scheme = 'xyz';
    return returnSourcesAndLayers(l, source, [layer]);
}

export function createWmtsLayer(l: ukisWmtsLayer) {
    const { source, layer } = createBaseLayer<RasterSourceSpecification>(l);
    source.tiles = [createGetTileUrl(l)];
    return returnSourcesAndLayers(l, source, [layer]);
}


type tmsReturnType<T> = T extends ukisRasterLayer ? LayerSourceSpecification :
    T extends ukisVectorLayer ? StyleSpecification : never;

export function createTmsLayer<T extends ukisRasterLayer | ukisVectorLayer>(l: T): tmsReturnType<T> {
    let layerSourceOrStyleSpecification: any;
    if (l instanceof ukisRasterLayer) {
        const sl = createXyzLayer(l);

        layerSourceOrStyleSpecification = sl as LayerSourceSpecification;

    } else if (l instanceof ukisVectorLayer) {
        const optionsStyle = l?.options?.style;
        if (optionsStyle && 'styleSpecification' in optionsStyle) {
            const styleSpecification = optionsStyle.clone === false
                ? optionsStyle.styleSpecification as StyleSpecification
                : clone(optionsStyle.styleSpecification) as StyleSpecification;
            const sourceKey = optionsStyle?.styleSource;
            Object.entries(styleSpecification.sources).forEach(item => {
                const key = item[0];
                const source = item[1];
                if (!(source as any).attribution && l.attribution) {
                    (source as any).attribution = l.attribution;
                }
                if (key === sourceKey) {
                    setSubdomains(l, source);
                }
            });
            styleSpecification.layers.forEach(ls => {
                (ls.metadata as any) = Object.assign(ls.metadata as any || {}, addUkisLayerMetadata(l))
                // Set not visible on start... This is not working with the new updateStyleLayerProperties
                if (!ls.layout) {
                    ls.layout = {
                        visibility: (l.visible) ? 'visible' : 'none'
                    }
                } else {
                    ls.layout.visibility = (l.visible) ? 'visible' : 'none'
                }
            });
            layerSourceOrStyleSpecification = styleSpecification as StyleSpecification;
            // TODO: merge styles??? 
            
        }
    }
    return layerSourceOrStyleSpecification;
}

/** use subdomains to setUrl/s on source */
function setSubdomains(l: ukisLayer, source: SourceSpecification): void {
    if (l instanceof ukisVectorLayer || l instanceof ukisRasterLayer) {
        if (l.subdomains && source.type === 'vector' || source.type === 'raster' || source.type === 'raster-dem') {
            if (l.type === 'wfs' && l instanceof ukisVectorLayer) {
                if (l.url && l.subdomains) {
                    source.tiles = [l.url.replace('{s}', `${l.subdomains[0]}-${l.subdomains[l.subdomains.length - 1]}`)];
                }
            } else {
                const urls = l.subdomains?.map((item) => {
                    if (l.url) {
                        return l.url.replace('{s}', `${item}`)
                    } else {
                        return undefined;
                    }
                }).filter(i => i);
                source.tiles = urls as string[];
            }
        }
    }
}

export function createGeojsonLayer(l: ukisVectorLayer) {
    const { source } = createBaseLayer<GeoJSONSourceSpecification>(l)
    let layers: LayerSpecification[] = [];
    if (typeof l.data === 'object') {
        if (l.data.type === 'Feature') {
            layers = [createLayersFromGeojsonTypes(l.data, l)];
        } else if (l.data.type === 'FeatureCollection') {
            if (!l.data || !l.data.features.length) {
                layers = creteDefaultGeojsonLayers(l);
            } else {
                const features: MapGeoJSONFeature[] = l.data.features;
                const geomTypes = features.map(i => i.geometry.type);
                const uniqueGeomTypes = geomTypes.filter((t, i) => geomTypes.findIndex(t2 => t2 === t) === i);
                const uniqueFeatures = [];
                const hasPoly = uniqueGeomTypes.filter(i => i === 'Polygon' || i === 'MultiPolygon').length;
                const hasLine = uniqueGeomTypes.filter(i => i === 'LineString' || i === 'MultiLineString').length;
                const hasPoint = uniqueGeomTypes.filter(i => i === 'Point').length;

                if (hasPoly) {
                    const defaultPoly = getDefaultGeoms().find(f => f.geometry.type === 'Polygon') as MapGeoJSONFeature;
                    uniqueFeatures.push(defaultPoly);
                }

                if (hasLine) {
                    const defaultLine = getDefaultGeoms().find(f => f.geometry.type === 'LineString') as MapGeoJSONFeature;
                    uniqueFeatures.push(defaultLine);
                }

                if (hasPoint) {
                    const defaultPoint = getDefaultGeoms().find(f => f.geometry.type === 'Point') as MapGeoJSONFeature;
                    uniqueFeatures.push(defaultPoint);
                }

                if (hasPoly && !hasLine) {
                    const defaultLine = getDefaultGeoms().find(f => f.geometry.type === 'LineString') as MapGeoJSONFeature;
                    uniqueFeatures.push(defaultLine);
                }

                layers = uniqueFeatures.map((f: MapGeoJSONFeature) => createLayersFromGeojsonTypes(f, l));
            }
        }
    } else {
        // url data
        const defaultGeom = getDefaultGeoms();
        layers = defaultGeom.map((f: any) => createLayersFromGeojsonTypes(f, l));
    }

    return returnSourcesAndLayers(l, source, layers);
}

export function createLayersFromGeojsonTypes(feature: MapGeoJSONFeature, l: ukisLayer, index?: number) {
    let layer: LayerSpecification = {} as never;

    // https://wiki.openstreetmap.org/wiki/Geojson_CSS
    // https://github.com/mapbox/simplestyle-spec/tree/master/1.1.0
    const defaultStyle = {
        fill: 'rgba(255,255,255,0.4)',
        stroke: '#3399CC',
        'stroke-width': 1.25,
        'circle-radius': 5
    } as const;
    const layerStyle = (l instanceof ukisVectorLayer && l.options?.style && 'styleSpecification' in l.options?.style) ? l.options.style.styleSpecification : undefined;

    const coalesce = <T>(key: keyof typeof defaultStyle) => {
        const style: DataDrivenPropertyValueSpecification<T> = ['coalesce', ['get', key], layerStyle?.[key] ?? defaultStyle[key]];
        return style;
    }

    const type = feature.geometry.type;
    switch (type) {
        case 'Polygon':
        case 'MultiPolygon':
            layer = {
                id: `${l.id}:fill`,
                type: 'fill',
                source: l.id,
                paint: {
                    'fill-opacity': l.opacity,
                    'fill-color': coalesce('fill')
                },
                layout: {
                    visibility: (l.visible) ? 'visible' : 'none'
                },
                metadata: {},
                filter: ['==', '$type', 'Polygon']
            };
            (layer.metadata as any)[UKIS_METADATA.filtertype] = l.filtertype;
            (layer.metadata as any)[UKIS_METADATA.layerID] = l.id;
            break;
        case 'LineString':
        case 'MultiLineString':
            layer = {
                id: `${l.id}:line`,
                type: 'line',
                source: l.id,
                paint: {
                    'line-opacity': l.opacity,
                    'line-color': coalesce('stroke'),
                    'line-width': coalesce('stroke-width')
                },
                layout: {
                    'line-join': 'round',
                    'line-cap': 'round',
                    visibility: (l.visible) ? 'visible' : 'none'
                },
                metadata: {},
                filter: ['in', '$type', 'LineString', 'Polygon']
            };
            (layer.metadata as any)[UKIS_METADATA.filtertype] = l.filtertype;
            (layer.metadata as any)[UKIS_METADATA.layerID] = l.id;
            break;
        case 'Point':
            layer = {
                id: `${l.id}:circle`,
                type: 'circle',
                source: l.id,
                paint: {
                    'circle-opacity': l.opacity,
                    'circle-stroke-opacity': l.opacity,
                    'circle-stroke-color': coalesce('stroke'),
                    'circle-color': coalesce('fill'),
                    'circle-radius': coalesce('circle-radius'),
                    'circle-stroke-width': coalesce('stroke-width'),
                },
                layout: {
                    visibility: (l.visible) ? 'visible' : 'none'
                },
                metadata: {},
                filter: ['==', '$type', 'Point']
            };
            (layer.metadata as any)[UKIS_METADATA.filtertype] = l.filtertype;
            (layer.metadata as any)[UKIS_METADATA.layerID] = l.id;
            break;
    }

    if (typeof index === 'number') {
        layer.id += `:${index}`;
    }

    if (l.maxZoom || l.maxZoom === 0) layer.maxzoom = l.maxZoom;
    if (l.minZoom || l.minZoom === 0) layer.minzoom = l.minZoom;

    return layer;
}

export function creteDefaultGeojsonLayers(l: ukisVectorLayer) {
    const defaultGeom = getDefaultGeoms();
    return defaultGeom.map((f) => createLayersFromGeojsonTypes(f, l));
}

function getDefaultGeoms() {
    const defaultGeom: GeoJSON.Feature[] = [
        {
            type: 'Feature',
            geometry: {
                type: 'Polygon',
                coordinates: [] as any
            },
            properties: {
            }
        },
        {
            type: 'Feature',
            geometry: {
                type: 'LineString',
                coordinates: [] as any
            },
            properties: {
            }
        },
        {
            type: 'Feature',
            geometry: {
                type: 'Point',
                coordinates: [] as any
            },
            properties: {

            }
        }
    ];
    return defaultGeom as MapGeoJSONFeature[];
}

/**
 * This could be improved by something like
 * - https://github.com/maplibre/maplibre-gl-js/discussions/1078 ->  addProtocol
 * - https://openlayers.org/en/latest/apidoc/module-ol_source_Vector.html#~LoadingStrategy
 * - https://openlayers.org/en/latest/apidoc/module-ol_source_TileWMS-TileWMS.html
 *  Or force the server to provide vector tiles :D -> e.g. https://docs.geoserver.org/main/en/user/extensions/vectortiles/tutorial.html
 */
export function createWfsLayer(l: ukisVectorLayer) {
    let url = null;
    if (l.url) {
        if (l.url.indexOf('http://') === 0 || l.url.indexOf('https://') === 0) {
            url = new URL(l.url);
        } else {
            url = new URL(l.url, window.location.origin);
        }

        // making sure that srsname is set to projection for GeoJson
        url.searchParams.set('srsname', 'EPSG:4326');
        // url.searchParams.set('bbox', `{bbox-epsg-3857},EPSG:3857`);

        l.url = url.toString();
    }

    return createGeojsonLayer(l);
}


export type KmlSourceSpecification = Omit<GeoJSONSourceSpecification, 'type'> & { type: "kml" };
export function createKmlLayer(l: ukisVectorLayer) {
    /**
     * use addSourceType('kml', KMLSource,...)
     * and extend the geojson source to convert kml to geojson and then use it.
     * see -> map-maplibre.component.ts
     */
    const { sources, layers } = createGeojsonLayer(l);
    const source: KmlSourceSpecification = sources[l.id] as never;
    source.type = 'kml';
    return returnSourcesAndLayers(l, source, layers);
}



export function createCustomLayer(l: ukisCustomLayer) {

    const isStyleSpec = l.custom_layer?.version && l.custom_layer?.sources && l.custom_layer?.layers;
    if (!isStyleSpec) {
        console.error('custom_layer is not a StyleSpecification');
    }

    const style = clone(l.custom_layer) as StyleSpecification;

    const sources: SourceIdSpecification = style.sources;
    Object.keys(sources).forEach(key => {
        const s = sources[key];
        if (!(s as any).attribution && l.attribution) {
            (s as any).attribution = l.attribution;
        }
    });


    const layers: LayerSpecification[] = style.layers;
    layers.forEach(ls => {
        // add l.id only if not already added
        if (ls.id.indexOf(l.id) === -1) {
            ls.id = `${ls.id}:${l.id}`;
        }
        ls.metadata = Object.assign(ls.metadata as any || {}, addUkisLayerMetadata(l));

        // Set visibility only if it is not ignored in a custom layer.
        // Allow hidden or always visible layers in a custom layer.
        const ignoreVisibility = (ls.metadata as any)?.[UKIS_METADATA.ignoreVisibility]
        if (!ignoreVisibility) {
            if (!ls.layout) {
                ls.layout = {};
            }
            ls.layout.visibility = (l.visible) ? 'visible' : 'none';
        }

        const opacityPaintProperty = (ls.paint) ? getOpacityPaintProperty(ls.type) : null;
        // Set the opacity only if it is not ignored in a custom layer.
        const ignoreOpacity = (ls.metadata as any)?.[UKIS_METADATA.ignoreOpacity]
        if (opacityPaintProperty && !ignoreOpacity) {
            if (!ls.paint) {
                ls.paint = {};
            }
            (ls.paint as any)[opacityPaintProperty] = l.opacity;
        }
    });


    return style;
}


export function createStackedLayer(l: StackedLayer) {
    if (l instanceof StackedLayer) {
        const layersStyles = l.layers.map(ml => {
            // Set visibility and opacity from the StackedLayer as start for all the layers
            // they will be updated later in map-component 
            ml.visible = l.visible;
            ml.opacity = l.opacity;

            /** popups are get from the olLayer later so add them */
            /* if (l.popup) {
                ml.popup = l.popup;
            } */

            /** events are get from the olLayer later so add them */
            /* if (l.events) {
                ml.events = l.events;
            } */

            /** Only crete layers that are not stacked. */
            if (ml instanceof StackedLayer !== true) {
                return createLayer(ml);
            }else{
                return undefined;
            }
        }).filter(i => i) as LayerSourceSpecification[];

        const sources: SourceIdSpecification | StyleSpecification['sources'] = {};
        const layers: LayerSpecification[] = [];
        // This has to be done like for a custom layer, so only one mlLayer exists for the stack.
        layersStyles.forEach(lsGroup => {
            lsGroup.layers.forEach(ls => {
                // add l.id only if not already added
                if (ls.id.indexOf(l.id) === -1) {
                    ls.id = `${ls.id}:${l.id}`;
                }
                ls.metadata = Object.assign(ls.metadata as any || {}, addUkisLayerMetadata(l));
                layers.push(ls);
            });

            Object.keys(lsGroup.sources).forEach(s => {
                sources[s] = lsGroup.sources[s];
            });
        });

        return {
            sources,
            layers
        } as LayerSourceSpecification;
    } else {
        console.log('layer is not of type StackedLayer!', l);
        return undefined;
    }
}

/**
 * all layers 
 */

export function createLayer(newLayer: ukisLayer) {
    let newLlayer: (LayerSourceSpecification | StyleSpecification | undefined);
    switch (newLayer.type) {
        case XyzLayertype:
            newLlayer = createXyzLayer(newLayer as ukisRasterLayer);
            break;
        case WmsLayertype:
            newLlayer = createWmsLayer(newLayer as ukisWmsLayer);
            break;
        case WmtsLayertype:
            newLlayer = createWmtsLayer(newLayer as ukisWmtsLayer);
            break;
        case TmsLayertype:
            newLlayer = createTmsLayer(newLayer as ukisVectorLayer | ukisRasterLayer);
            break;
        case GeojsonLayertype:
            newLlayer = createGeojsonLayer(newLayer as ukisVectorLayer);
            break;
        case KmlLayertype:
            newLlayer = createKmlLayer(newLayer as ukisVectorLayer);
            break;
        case WfsLayertype:
            newLlayer = createWfsLayer(newLayer as ukisVectorLayer);
            break;
        case CustomLayertype:
            newLlayer = createCustomLayer(newLayer as ukisCustomLayer);
            break;
        case StackedLayertype:
            newLlayer = createStackedLayer(newLayer as StackedLayer);
            break;
    }
    return newLlayer;
}


export function updateSource(
    map: glMap,
    layer: ukisLayer,
    oldSource: Source,
    layerSpecification?: LayerSourceSpecification | StyleSpecification
) {
    /**
     * why we do not use oldSource -> from map.getSource(mllayer.source); and try to update it? -> currently does not emit updates of single layers
     * we would have to do all things manually e.g. map.getSource(...).setTiles(), ... setUrl(), unloadTile()... and also events??
     * 
     * e.g. to update url of tiles 
     * const source = map.getSource(...);
     *  source.setTiles([
     *     'https://example.com/tiles/{z}/{x}/{y}.pbf?param=value'
     *  ]);
     */

    // layer.id is used here because we use this on creation of the layers 
    // for custom layers we have the problem that this could be different, then we try to use oldSourceId
    const currentStyle = map.getStyle();
    const hasSourceLayerId = currentStyle.sources[layer.id];
    const oldSourceId = (hasSourceLayerId) ? layer.id : oldSource.id;
    const oldSourceSpec = currentStyle.sources[oldSourceId];
    const newLS = layerSpecification ?? createLayer(layer);
    const newSourceSpec = newLS?.sources[oldSourceId];
    if (!oldSourceSpec) {
        return;
    }
    if (!newSourceSpec) {
        throw new Error(`Cannot update source "${oldSourceId}": it is missing from the layer specification.`);
    }
    if (propsEqual(newSourceSpec, oldSourceSpec)) {
        return;
    }

    const allLayers = currentStyle.layers;
    const layersWithSource = allLayers.filter(l => l.type !== 'background' && l.source === oldSourceId);
    const sourceLayerIds = new Set(layersWithSource.map(l => l.id));
    const nextLayerOutsideSource: (LayerSpecification | undefined)[] = new Array(allLayers.length);
    let nextOutsideSource: LayerSpecification | undefined;
    for (let index = allLayers.length - 1; index >= 0; index--) {
        const currentLayer = allLayers[index];
        if (!sourceLayerIds.has(currentLayer.id)) {
            nextOutsideSource = currentLayer;
        }
        nextLayerOutsideSource[index] = nextOutsideSource;
    }
    const layerIndexes = new Map(allLayers.map((currentLayer, index) => [currentLayer.id, index]));
    const layersWithBeforeId = layersWithSource.map(currentLayer => {
        const index = layerIndexes.get(currentLayer.id);
        return {
            layer: currentLayer,
            beforeId: index !== undefined ? nextLayerOutsideSource[index]?.id : undefined
        };
    });

    layersWithSource.forEach(currentLayer => {
        map.removeLayer(currentLayer.id);
    });
    map.removeSource(oldSourceId);
    map.addSource(oldSourceId, newSourceSpec);
    layersWithBeforeId.forEach(({ layer: mapLayer, beforeId }) => {
        if (beforeId && map.getLayer(beforeId)) {
            map.addLayer(mapLayer, beforeId);
        } else {
            map.addLayer(mapLayer);
        }
    });
}

export function updateStyleLayerProperties(
    map: glMap,
    mllayer: StyleLayer,
    layer: ukisLayer,
    styleLayerSpecification?: LayerSpecification
) {
    // https://maplibre.org/maplibre-style-spec/layers/#layer-properties
    // paint -> map.setPaintProperty(l.id...)
    // layout -> map.setLayoutProperty(l.id...)
    // maxzoom/minzoom -> map.setLayerZoomRange(l.id...)
    // filter -> map.setFilter(l.id...)
    // source -> mllayer.source =
    // source-layer -> mllayer.sourceLayer =
    // metadata -> TODO

    const styleLayerId = (mllayer.metadata as IukisMetadata | undefined)?.[UKIS_METADATA.styleLayerID] ?? mllayer.id;
    const newLS = styleLayerSpecification ? undefined : createLayer(layer);
    const newStyleLayerSource = styleLayerSpecification ?? (newLS ? newLS.layers.find(l => l.id === styleLayerId) : undefined);
    const newStyleLayer = newStyleLayerSource ? {
        ...newStyleLayerSource,
        id: mllayer.id,
        metadata: {
            ...(newStyleLayerSource.metadata as Record<string, unknown> | undefined),
            [UKIS_METADATA.styleLayerID]: styleLayerId
        }
    } as LayerSpecification : undefined;

    if (newStyleLayer) {
        Object.entries(newStyleLayer).map((p) => {
            const propKey = p[0];
            const value = p[1];
            switch (propKey) {
                case 'paint':
                    const diff = Object.entries(value as never).map(item => {
                        const key = item[0];
                        // Set opacity only if it is not ignored in a custom layer. Here we do not need to check for UKIS_METADATA.ignoreOpacity like on setOpacity because it is set in -> createLayer(layer) -> createCustomLayer
                        const oldProp = mllayer.getPaintProperty(key);
                        const newProp = item[1];
                        if (!propsEqual(oldProp as never, newProp as never)) {
                            if (map.getTerrain()) {
                                // if has terrain use workaround remove and add layer
                                return true;
                            } else {
                                // https://github.com/maplibre/maplibre-gl-js/issues/3001
                                map.setPaintProperty(mllayer.id, key, newProp);
                                // map.style.setPaintProperty(mllayer.id, key, newProp);
                                return false;
                            }
                        } else {
                            return false;
                        }
                    }).filter(i => i === true);

                    // workaround remove and add layer
                    // https://github.com/maplibre/maplibre-gl-js/issues/3001
                    if (diff.length) {
                        // get beforeId before layer is removed, then the layer can be removed and added again
                        const beforeId = getLayerbeforeId(map, mllayer);
                        map.removeLayer(mllayer.id);
                        map.addLayer(newStyleLayer, beforeId);
                    }

                    break;
                case 'layout':
                    // Set visibility only if it is not ignored in a custom layer. Here we do not need to check for UKIS_METADATA.ignoreVisibility] like on setVisibility because it is set in -> createLayer(layer) -> createCustomLayer
                    Object.entries(value as never).forEach((item) => {
                        const key = item[0];
                        const oldProp = mllayer.getLayoutProperty(key);
                        const newProp = item[1];
                        if (oldProp !== newProp) {
                            map.setLayoutProperty(mllayer.id, key, newProp);
                        }
                    })
                    break;
                case 'maxzoom':
                    if (mllayer.maxzoom !== value) {
                        map.setLayerZoomRange(mllayer.id, mllayer.minzoom, value as number);
                    }
                    break;
                case 'minzoom':
                    if (mllayer.minzoom !== value) {
                        map.setLayerZoomRange(mllayer.id, value as number, mllayer.maxzoom);
                    }
                    break;
                case 'filter':
                    const newFilter = value as FilterSpecification;
                    let filterChnanged = false;
                    if (newFilter) {
                        const oldFilter = mllayer.filter;
                        if (oldFilter) {
                            filterChnanged = !propsEqual(oldFilter as never, newFilter as never);
                        } else {
                            filterChnanged = true
                        }

                        if (newStyleLayer.type !== 'background' && filterChnanged) {
                            map.setFilter(mllayer.id, value as FilterSpecification);
                        }
                    }
                    break;
                case 'source':
                    if (mllayer.source !== value) {
                        mllayer.source = value as string;
                    }
                    break;
                case 'source-layer':
                    if (mllayer.sourceLayer !== value) {
                        mllayer.sourceLayer = value as string;
                    }
                    break;
            }
        });
    }
}

export function updateSourceTiles(sources: StyleSpecification['sources'],
    sourceId: string, 
    sourceType:'vector' | 'raster' | 'raster-dem', 
    tiles: string[] | ((item: URL) => string)) {
    if (sources[sourceId].type === sourceType) {
        const source = sources[sourceId];
        let newtiles;
        if(Array.isArray(tiles)){
            newtiles = tiles;
        }else{
            newtiles = source.tiles?.map(item => {
            const url = new URL(item);
            const newUrl = tiles(url);
                return newUrl
            });
        }
        sources[sourceId] = {...source,
            tiles: newtiles
        }
        return sources;
    }else{
        return undefined;
    }
}
