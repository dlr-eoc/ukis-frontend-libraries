import { Component, ElementRef, NgZone, ViewEncapsulation, ChangeDetectionStrategy, inject, viewChild, afterEveryRender, effect, afterNextRender, DestroyRef, input } from '@angular/core';
import { Map as glMap, MapLibreEvent, NavigationControl, ScaleControl, StyleSpecification, StyleLayer, GeoJSONSource, Evented, addSourceType } from 'maplibre-gl';
import { setExtent, setCenter, setZoom, getExtent, getAllLayers, getUkisLayerIDs, removeLayerAndSource, changeOrderOfLayers, setRotation, setPitch, getRotation, getUkisLayerMetadata, UKIS_METADATA } from './maplibre.helpers';

import { MapState, MapStateService, WebMercator, WGS84, TepsgCode } from '@dlr-eoc/services-map-state';
import { LayersService, TFiltertypes, TFiltertypesUncap, Layer as ukisLayer } from '@dlr-eoc/services-layers';


import { Subject, Subscription } from 'rxjs';
import { combineLatestWith, delay } from 'rxjs/operators';
import { MapMaplibreService } from './map-maplibre-svc';
import toGeoJson from '@mapbox/togeojson';
import type { IukisMetadata } from './maplibre.helpers';

type Tgroupfiltertype = TFiltertypesUncap | TFiltertypes;

interface ISourceTypes {
  kml: boolean;
}

interface IprojMapping {
  globe: typeof WGS84;
  mercator: typeof WebMercator
}
/**
 * This has to be global, because maplibre does this the same way
 * https://github1s.com/maplibre/maplibre-gl-js/blob/main/src/source/source.ts#L18-L19
 */
const hasSourceType = {} as ISourceTypes;


@Component({
  imports: [],
  selector: 'ngx-ukis-map-maplibre',
  styleUrl: './map-maplibre.scss',
  templateUrl: './map-maplibre.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  encapsulation: ViewEncapsulation.None
})
export class MapMaplibreComponent {
  readonly layersSvc = input.required<LayersService>();
  readonly mapStateSvc = input.required<MapStateService>({ alias: 'mapState' });

  mapDivView = viewChild.required<ElementRef>('mapDiv');
  map!: glMap
  subs: Subscription[] = [];

  mapCreated = new Subject<boolean>();

  /** [width, height] */
  public mapSize = [0, 0];
  private mapLoaded = false;
  private initialMapStateSet = false;
  private initialMapState: MapState | null = null;
  private mapSvc = inject(MapMaplibreService);
  private ngZone = inject(NgZone);
  private destroyRef = inject(DestroyRef);
  constructor() {

    // old ngOnInit()
    const effectRef = effect(() => {
      if (!this.layersSvc()) {
        console.error(`provide a LayersService as Input to ukis-map-leaflet`);
      }

      if (!this.mapStateSvc()) {
        console.error(`provide a MapStateService as Input to ukis-map-leaflet`);
      }

      /** Subscribe to mapStateSvc before map is created */
      this.subscribeToMapState();

      /** subscribe to layers oninit so they get pulled after view init */
      this.subscribeToLayers();
      effectRef.destroy();
    }, { manualCleanup: true });

    /**
     * old ngAfterViewInit()
     * - set target of ol map after angular has rendered the element
     * - then subscribe to map events
     */
    afterNextRender(() => {
      this.initMap();

      /** Subscribe to map events when the map is completely created  */
      this.subscribeToMapEvents();
      // this.map.getTargetElement().addEventListener('mouseleave', this.removePopupsOnMouseLeave);
    });

    /**
     * old ngAfterViewChecked()
     * 
     * compare map and container size to update Map Size on container resize
     */
    afterEveryRender(() => {
      this.updateMapSize();
    });

    this.destroyRef.onDestroy(() => {
      const lastMapState = this.mapStateSvc().getMapState().value;
      lastMapState.options.notifier = 'user';
      this.mapStateSvc().setMapState(lastMapState);
      /** clean up all events on destroy */
      this.subs.forEach(s => s.unsubscribe());
      if (this.map) {
        this.map.off('moveend', this.mapOnMoveend);
        // this.mapDivView.nativeElement.removeEventListener('mouseleave', this.removePopupsOnMouseLeave);
      }
    });
   }

  /**
   * https://maplibre.org/maplibre-gl-js-docs/api/
   *
   * https://github.com/maplibre/ngx-maplibre-gl
   *
   * */
  private initMap() {
    // https://github.com/maptiler/angular-template-maplibre-gl-js/blob/master/src/app/map/map.component.ts
    // zone? : https://github.com/Wykks/ngx-mapbox-gl/blob/main/libs/ngx-mapbox-gl/src/lib/map/map.service.ts#L104
    // NgZone.assertNotInAngularZone();

    // for font styles: The easiest way to turn your custom fonts into files compatible with maplibre-gl - https://github.com/maplibre/font-maker

    const baseStyle: StyleSpecification = {
      "version": 8,
      "name": "Merged Style Specifications",
      "metadata": {
      },
      "sources": {},
      "sprite": "https://openmaptiles.github.io/positron-gl-style/sprite",
      "glyphs": "https://fonts.openmaptiles.org/{fontstack}/{range}.pbf",
      "layers": []
    };

    this.map = new glMap({
      container: this.mapDivView().nativeElement,
      style: baseStyle as StyleSpecification
    });

    this.addCustomSources();
    this.setControls();

    if (!this.layersSvc()) {
      console.log('there is no layersSvc as defined!');
    }

    if (!this.mapStateSvc()) {
      console.log('there is no mapStateSvc as defined!');
    }



    this.map.once('load', () => {
      // first wait till map and style load then layers can be add
      // TODO: replace mapLoaded and mapCreated with a signal state
      this.mapLoaded = true;
      this.mapCreated.next(true);
      this.mapSvc.map.next(this.map);
      this.updateMapSize();
    });
  }

  private addCustomSources() {
    if (!hasSourceType['kml']) {
      this.addKmlSourceType();
      hasSourceType['kml'] = true;
    }
  }

  private addKmlSourceType() {
    /**
      * add custom source
      * https://github.com/maplibre/maplibre-gl-js/blob/4619234968089ee67f761bde6ce24e1f861fb8c6/src/source/geojson_source.ts#L266
      * https://github.com/jimmyrocks/mapbox-gl-custom-protocol/blob/main/src/index.ts#L44
      * https://github.com/indus/mapsrc/blob/main/packages/TOPO/src/mapsrcTOPO.ts
      * https://github.com/mapbox/mapbox-gl-js/issues/2920
      */
    const FeatureCollection = { 'type': 'FeatureCollection', 'features': [] };
    class KMLSource extends GeoJSONSource {
      constructor(id: string, { data, ...options }: any, dispatcher: any, eventedParent: Evented) {
        super(id, Object.assign(options, { data: FeatureCollection }), dispatcher, eventedParent);
        this.id = id;
        this.type = "geojson";
        this._options.data = data;
        this._preSetData(data);
      }

      override setData(data: GeoJSON.GeoJSON | string, waitForCompletion?: true): Promise<void>;
      override setData(data: GeoJSON.GeoJSON | string, waitForCompletion?: false): this;
      override setData(data: GeoJSON.GeoJSON | string, waitForCompletion?: boolean): this | Promise<void> {
        this._preSetData(data);
        const newData = this._data.url || this._data.geojson;
        if (newData) {
          if (!waitForCompletion) {
            return super.setData(newData);
          } else {
            return super.setData(newData, waitForCompletion);
          }
        } else {
          return this;
        }
      }

      /** kml string or url */
      _preSetData(data: GeoJSON.GeoJSON | string) {
        if (typeof data === 'string' && data.includes('.kml')) {
          var req = new XMLHttpRequest();
          req.open("GET", <string>data);
          req.responseType = "text";
          req.addEventListener("load", () => this.setData(req.response));
          req.send();
        } else if (typeof data === 'string' && data.includes('<?xml')) {
          this._options.data = data;
          const geojson = this._dataToGeojson(data);
          this._data.geojson = geojson;
        } else {
          console.error("KMLSource expects a URL or a KML (XML) as string 'data'");
        }
      }

      _dataToGeojson(data: string) {
        const parser = new DOMParser();
        const xmlDoc = parser.parseFromString(data, "text/xml");
        return toGeoJson.kml(xmlDoc);
      }
    }

    // https://github1s.com/maplibre/maplibre-gl-js/blob/4619234968089ee67f761bde6ce24e1f861fb8c6/src/source/source.ts#L130-L131
    // return registeredSources[name];
    // addSourceType -> registeredSources[name] = SourceType
    // getSourceType -> return registeredSources[name]
    addSourceType('kml', KMLSource);
  }

  private setControls() {
    this.map.setMaxPitch(75);

    const nav = new NavigationControl({
      showCompass: true,
      showZoom: true,
      visualizePitch: true
    });
    this.map.addControl(nav, 'top-left');

    const scale = new ScaleControl({
      unit: 'metric'
    });
    this.map.addControl(scale, 'bottom-left');


    /* const attribution = new AttributionControl({
      compact: false
    });
    this.map.addControl(attribution, 'bottom-right'); */
  }


  private subscribeToMapEvents() {
    this.map.on('moveend', this.mapOnMoveend);

    /**
     * TODO: Popups
     * handle click and pointermove/mousemove
     */

    /**
     * TODO:
     * handle double click
     */
  }

  private mapOnMoveend = (evt: MapLibreEvent<MouseEvent | TouchEvent | WheelEvent | undefined>) => {
    const oldMapState = this.mapStateSvc().getMapState().getValue();
    const zoom = this.map.getZoom();
    const latLng = this.map.getCenter();
    const extent = getExtent(this.map, true);
    const nativeExtent = getExtent(this.map, false);
    const viewAngle = this.map.getPitch();
    const rotation = getRotation(this.map);
    // https://maplibre.org/maplibre-style-spec/projection/
    const projectionSpecType = this.map.getProjection()?.type as keyof IprojMapping;
    const projMapping = { globe: WGS84, mercator: WebMercator };
    let epsg = projMapping.mercator as TepsgCode;
    if (Array.isArray(projectionSpecType)) {
      // TODO: Perhaps this won't work in all cases.
      epsg = projectionSpecType.pop() as TepsgCode;
    } else if (typeof projectionSpecType === 'string') {
      epsg = projMapping[projectionSpecType] as TepsgCode;
    }

    const newCenter = { lat: latLng.lat, lon: latLng.lng };
    const ms = new MapState(zoom, newCenter, { notifier: 'map' }, extent, nativeExtent, oldMapState.time, viewAngle, rotation, epsg);
    this.mapStateSvc().setMapState(ms);
  };

  private updateMapSize() {
    const mapDiv = this.getMapDiv();
    if (!mapDiv || !this.mapLoaded || mapDiv.width === 0 || mapDiv.height === 0) {
      return;
    }

    /**
    * If container size and map size are equal (map size 'stable')
    * Get last state from mapStateSvc and set it, so a User can set the initial MapState in a component on ngOnInit
    * Update map size before so view.fit can calculate correct center
    */
    if (mapDiv.width !== this.mapSize[0] || mapDiv.height !== this.mapSize[1]) {
      this.ngZone.runOutsideAngular(() => {
        // resize triggers setMapState so mapStateSvc.getLastAction().getValue() was incorrect -> now use the initialMapState
        this.map.resize();
        const container = this.map.getContainer();
        this.mapSize = [container.clientWidth, container.clientHeight];
      });
    }

    if (!this.initialMapStateSet) {
      const initialMapState = this.initialMapState;
      this.initialMapStateSet = true;
      if (initialMapState) {
        this.applyMapState(initialMapState);
      }
    }
  }

  private setMapState(mapState: MapState) {
    if (!this.initialMapStateSet) {
      if (!this.initialMapState || mapState.options.notifier === 'user') {
        this.initialMapState = mapState;
      }
      return;
    }

    this.applyMapState(mapState);
  }

  private applyMapState(mapState: MapState) {
    const lastAction = this.mapStateSvc().getLastAction().getValue();
    if (mapState.options.notifier === 'user' && this.map) {
      if (lastAction === 'setExtent') {
        setExtent(this.map, mapState.extent, true);
      } else if (lastAction === 'setState') {
        setZoom(this.map, mapState.zoom, mapState.options.notifier);
        setCenter(this.map, [mapState.center.lon, mapState.center.lat], true);
        setRotation(this.map, mapState.rotation);
        setPitch(this.map, mapState.viewAngle);
      } else if (lastAction === 'setRotation') {
        setRotation(this.map, mapState.rotation);
      } else if (lastAction === 'setAngle') {
        setPitch(this.map, mapState.viewAngle);
      }
    }
  }

  private getMapDiv() {
    if (this.mapDivView() && this.mapDivView().nativeElement) {
      return {
        width: this.mapDivView().nativeElement.offsetWidth,
        height: this.mapDivView().nativeElement.offsetHeight
      }
    } else {
      return null;
    }
  }

  private subscribeToMapState() {
    const mapStateSvc = this.mapStateSvc();
    if (mapStateSvc) {
      const mapStateOn = mapStateSvc.getMapState().subscribe((item) => this.setMapState(item));
      this.subs.push(mapStateOn);
    }
  }

  // --------------------------------------------------

  private subscribeToLayers() {
    // add and remove layers
    const layersSvc = this.layersSvc();
    if (layersSvc) {
      /**
       * use delay https://blog.angular-university.io/angular-debugging/#analternativeusingrxjs
       * Expression has changed after it was checked
       * -> addBaseLayers changes visible in layers array
       * -> better try to create layers before the map is created, but add them when the map is created.
       */
      const onBaselayers = this.mapCreated.asObservable().pipe(delay(0), combineLatestWith(layersSvc.getBaseLayers()))
        .subscribe((obs) => this.addUpdateBaseLayers(obs[1].filter((l) => this.mapSvc.layerIsSupported(l))));
      this.subs.push(onBaselayers);

      const onLayers = this.mapCreated.asObservable().pipe(delay(0), combineLatestWith(layersSvc.getLayers()))
        .subscribe((obs) => this.addUpdateLayers(obs[1].filter((l) => this.mapSvc.layerIsSupported(l)), 'layers'));
      this.subs.push(onLayers);

      const onOverlays = this.mapCreated.asObservable().pipe(delay(0), combineLatestWith(layersSvc.getOverlays()))
        .subscribe((obs) => this.addUpdateLayers(obs[1].filter((l) => this.mapSvc.layerIsSupported(l)), 'overlays'));
      this.subs.push(onOverlays);
    }
  }



  private addUpdateBaseLayers(layers: ukisLayer[]) {
    const filtertype = 'baselayers';
    // this is like map change style but we only like to update nor recreat alle style
    // map.setStyle(): https://maplibre.org/maplibre-gl-js/docs/API/classes/Map/
    // Changes in sprites and glyphs cannot be diffed.
    const visiblelayers = layers.filter(i => i.visible);


    /** if order of layer ids has changed add new layers */
    const mapLayers = getUkisLayerIDs(this.map, filtertype);
    const layerIDs = new Set(layers.map(l => l.id));
    const removedLayers = mapLayers.filter(id => !layerIDs.has(id));
    const layerSetChanged = removedLayers.length > 0 || layers.some(l => !mapLayers.includes(l.id));

    if (layerSetChanged) {
      // set only one visible at start
      if (layers.length > 0 && visiblelayers.length === 0) {
        layers[0].visible = true;
      } else if (visiblelayers.length > 1) {
        layers.forEach(l => l.visible = false);
        layers[0].visible = true;
      }

      removeLayerAndSource(this.map, removedLayers);
      this.mapSvc.setUkisLayers(layers, filtertype, this.map);
      changeOrderOfLayers(this.map, layers, getUkisLayerIDs(this.map, filtertype), filtertype);
    } else {
      /** if layers already on the map - update them */
      this.updateLayers(layers, mapLayers, filtertype);
    }
    // console.log(layers, 'visible', visiblelayers, 'map -', mapLayers, 'map visible -', visibleMapLayers)
  }

  private addUpdateLayers(layers: ukisLayer[], filtertype: Tgroupfiltertype) {
    // this.map.addSource or update (this.map.removeLayer and this.map.addLayer)
    // and this.map.addLayer or update (this.map.removeLayer and this.map.addLayer)


    const mapLayers = getUkisLayerIDs(this.map, filtertype);
    const layerIDs = new Set(layers.map(l => l.id));
    const removedLayers = mapLayers.filter(id => !layerIDs.has(id));
    const layerSetChanged = removedLayers.length > 0 || layers.some(l => !mapLayers.includes(l.id));

    if (layerSetChanged) {
      //TODO: if layer was StyleSpecification how to remove all things from it
      removeLayerAndSource(this.map, removedLayers);
      // console.log(`reset ${filtertype}`, layers, mapLayers);
      this.mapSvc.setUkisLayers(layers, filtertype, this.map);
      changeOrderOfLayers(this.map, layers, getUkisLayerIDs(this.map, filtertype), filtertype);
    } else {
      /** if layers already on the map - length not changed - update them */
      this.updateLayers(layers, mapLayers, filtertype);
      // console.log(`update ${filtertype}`, layers, mapLayers);
    }

  }

  private updateLayers(layers: ukisLayer[], mapLayerIds: string[], filtertype: Tgroupfiltertype) {
    changeOrderOfLayers(this.map, layers, mapLayerIds, filtertype);

    for (const layer of layers) {
      const mllayers = getAllLayers(this.map).filter(l => {
        const ukismetadata = getUkisLayerMetadata(l as StyleLayer);
        const ukisID = UKIS_METADATA.layerID as keyof IukisMetadata;
        return ukismetadata[ukisID] === layer.id;
      }).map(l => this.map.getLayer(l.id)).filter(l => l);

      mllayers.forEach(l => {
        this.mapSvc.updateMlLayer(l as any, layer, this.map);
      });
    }
  }
}




