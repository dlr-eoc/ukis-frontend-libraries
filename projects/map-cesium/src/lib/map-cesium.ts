import { AfterViewInit, ChangeDetectionStrategy, Component, ElementRef, inject, OnDestroy, OnInit, viewChild, ViewEncapsulation, input } from '@angular/core';
import { IMapStateOptions, MapState, MapStateService } from '@dlr-eoc/services-map-state';
import { Subscription, Subject } from 'rxjs';
import { skip } from 'rxjs/operators';
import { MapCesiumService } from './map-cesium-svc';
import { LayersService, Layer, TFiltertypes, TFiltertypesUncap } from '@dlr-eoc/services-layers';
import { Viewer } from '@cesium/widgets';
import { ScreenSpaceEventHandler, ScreenSpaceEventType, GeoJsonDataSource } from '@cesium/engine';

export interface ICesiumControls {
  //See: https://cesium.com/learn/cesiumjs/ref-doc/Viewer.html#.ConstructorOptions
  timeline?: boolean;
  animation?: boolean;
  sceneModePicker?: boolean;
  homeButton?: boolean;
  baseLayerPicker?: boolean;
  geocoder?: boolean;
  navigationHelpButton?: boolean;
  navigationInstructionsInitiallyVisible?: boolean;
  fullscreenButton?: boolean;
  scene3DOnly?: boolean;
  infoBox?: boolean;
  selectionIndicator?: boolean;
  enablePopups?: boolean;
  //Also you can define an Cesium ion Access Token, https://cesium.com/learn/ion/cesium-ion-access-tokens/
  ionAccessToken?: string;
  //In the same way you can provide a personal key for Google Maps, https://cesium.com/learn/cesiumjs-learn/cesiumjs-photorealistic-3d-tiles/
  GoogleMapsApiKey?: string;
  //default globe color as hex string
  globeColor?: string;
}

declare type Tgroupfiltertype = TFiltertypesUncap | TFiltertypes;

@Component({
  selector: 'ngx-ukis-map-cesium',
  styleUrl: './map-cesium.scss',
  templateUrl: './map-cesium.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  encapsulation: ViewEncapsulation.None
})
export class MapCesiumComponent implements OnInit, AfterViewInit, OnDestroy {

  readonly mapDivView = viewChild.required<ElementRef<HTMLDivElement>>('cesiumMapDiv');
  readonly creditDivView = viewChild.required<ElementRef<HTMLDivElement>>('cesiumCreditDiv');
  readonly twoDlayersSvc = input<LayersService | undefined>(undefined);
  readonly threeDlayersSvc = input<LayersService | undefined>(undefined);
  readonly mapStateSvc = input.required<MapStateService>({ alias: 'mapState' });
  readonly controls = input.required<ICesiumControls>();
  readonly timeInterval = input<string[] | undefined>(undefined);
  readonly startTime = input<(string | null) | undefined>(undefined);

  viewer!: Viewer;
  subs: Subscription[] = [];
  mapCreated = new Subject<boolean>();
  initState = true;

  public mapSvc = inject(MapCesiumService);
  constructor() { }

  ngOnInit(): void {
    if (!this.twoDlayersSvc()) {
      console.error(`provide a LayersService as Input to ngx-ukis-map-cesium`);
    }
    if (!this.mapStateSvc()) {
      console.error(`provide a MapStateService as Input to ngx-ukis-map-cesium`);
    }
    this.mapSvc.removeAll2DLayers();

    //Set start time, if available
    const startTime = this.startTime();
    if (startTime) {
      this.mapSvc.initTime(startTime);
    }
  }
  ngAfterViewInit(): void {
    this.initMap();
    this.subscribeToLayers();


    /** Get last state from mapStateSvc and set it, so a User can set the initial MapState in a component */
    const oldMapState = this.mapStateSvc().getMapState().getValue();
    this.setMapState(oldMapState);
    // set viewAngle and rotation seperatly again, as their values are not set by the viewer the first time
    this.mapSvc.setViewAngle(oldMapState.viewAngle);
    this.mapSvc.setRotation(oldMapState.rotation);
    /** Subscribe to map events when the map is completely created  */
    this.subscribeToMapEvents();
    /** Subscribe to mapStateSvc */
    this.subscribeToMapState();

  }

  ngOnDestroy(): void {
    /**
     * Set the last MapState on Destroy. When the component is reinitialized, this MapState is used
     */
    const lastMapState = this.calcMapStateFromCamera('user');
    this.mapStateSvc().setMapState(lastMapState);

    /** clean up all events on destroy */
    this.subs.forEach(s => s.unsubscribe());
    if (this.viewer?.scene?.primitives) {
      this.viewer.imageryLayers.removeAll();
      this.viewer.dataSources.removeAll();
      this.viewer.scene.primitives.removeAll();
      this.viewer.destroy();
    }
    this.mapSvc.destroyLayerGrpoups();
  }


  public initMap() {
    if (this.mapDivView().nativeElement) {
      const timeInterval = this.timeInterval();
      if (timeInterval) {
        this.mapSvc.setTimeInterval(timeInterval);
      }
      this.mapSvc.setControls(this.controls());
      const cesiumView = this.mapSvc.createMap(this.mapDivView().nativeElement);
      this.viewer = cesiumView.viewer;
      this.mapCreated.next(true);
    }
  }

  private subscribeToLayers() {

    // 2D layer
    const twoDlayersSvc = this.twoDlayersSvc();
    if (twoDlayersSvc) {
      const onBaselayers = twoDlayersSvc.getBaseLayers().subscribe((layers) => this.addUpdateBaseLayers(layers));
      this.subs.push(onBaselayers);

      const onLayers = twoDlayersSvc.getLayers().subscribe((layers) => this.addUpdate2DLayers(layers, 'layers'));
      this.subs.push(onLayers);

      const onOverlays = twoDlayersSvc.getOverlays().subscribe((layers) => this.addUpdate2DLayers(layers, 'overlays'));
      this.subs.push(onOverlays);
    }

    // 3D layer
    const threeDlayersSvc = this.threeDlayersSvc();
    if (threeDlayersSvc) {

      const onTerrainLayers = threeDlayersSvc.getBaseLayers().subscribe((layers) => this.addUpdateTerrainLayers(layers));
      this.subs.push(onTerrainLayers);

      const on3DLayers = threeDlayersSvc.getLayers().subscribe((layers) => this.addUpdate3DLayers(layers, 'layers'));
      this.subs.push(on3DLayers);

    }
  }

  private subscribeToMapState() {
    const mapStateSvc = this.mapStateSvc();
    if (mapStateSvc) {
      const mapStateOn = mapStateSvc.getMapState().pipe(skip(1)).subscribe((state) => this.setMapState(state));
      this.subs.push(mapStateOn);
    }
  }

  private setMapState(mapState: MapState) {
    const lastAction = this.mapStateSvc().getLastAction().getValue();
    if (mapState.options.notifier === 'user') {
      if (lastAction === 'setExtent') {
        this.mapSvc.setExtent(mapState.extent, true);
      } else if (lastAction === 'setState') {
        this.mapSvc.setZoom(mapState.zoom);
        this.mapSvc.setCenter(mapState.center);
        this.mapSvc.setRotation(mapState.rotation);
        this.mapSvc.setViewAngle(mapState.viewAngle);
      } else if (lastAction === 'setRotation') {
        this.mapSvc.setRotation(mapState.rotation);
      } else if (lastAction === 'setAngle') {
        this.mapSvc.setViewAngle(mapState.viewAngle);
      }
    }
    else if (mapState.options.notifier === 'map') {
      this.mapSvc.updateTime(mapState.time);
    }
  }

  private calcMapStateFromCamera(notifier: IMapStateOptions['notifier']) {
    const time = this.mapStateSvc().getMapState().getValue().time;
    const zoom = this.mapSvc.getZoom();
    const newCenter = this.mapSvc.getCenter();
    const extent = this.mapSvc.getCurrentExtent();
    const nativeExtent = extent; // there is no projection extent?
    const epsg = this.mapSvc.EPSG;
    const viewAngle = this.mapSvc.getViewAngle();
    const rotation = this.mapSvc.getRotation();
    return new MapState(zoom, newCenter, { notifier }, extent, nativeExtent, time, viewAngle, rotation, epsg);
  }

  private subscribeToMapEvents() {
    this.viewer.camera.changed.addEventListener((evt) => {
      const ms = this.calcMapStateFromCamera('map');
      this.mapStateSvc().setMapState(ms);
    });

    const controls = this.controls();
    if (controls.infoBox) {
      //Changing entitiy parameters for the display in he infoBox window
      this.viewer.selectedEntityChanged.addEventListener(() => {
        const entity = this.viewer.selectedEntity;
        //change infoBox title
        const titleDiv = this.viewer.infoBox.container.getElementsByClassName('cesium-infoBox-title')[0];
        titleDiv.innerHTML = 'Layer Attributes';
        if (entity) {
          if (entity.entityCollection?.owner instanceof GeoJsonDataSource) {
            titleDiv.innerHTML = entity.entityCollection.owner.name;
            entity.name = entity.entityCollection.owner.name;
          } else {
            entity.name = 'Layer Attributes';
          }
          if (entity.description) {
            // @ts-expect-error - https://github.com/CesiumGS/cesium/pull/13885
            const description = entity.description.getValue(this.mapSvc.cesiumCurrentTime);
            const contentDiv = this.viewer.infoBox.container.getElementsByClassName('cesium-infoBox-content')[0];
            contentDiv.innerHTML = description;
            entity.name = 'Layer Attributes';

            //TODO: Fetch layer info for formatting the getFeatureInfo data, like specific units or value rounding.
          }
        }
      });
    }

    //Show the popup on click
    if (controls.enablePopups) {
      const cesiumEventHandler = new ScreenSpaceEventHandler(this.viewer.scene.canvas);
      cesiumEventHandler.setInputAction((e: any) => {
        //get camera ray at picked position and get layer features at picked location
        const ray = this.viewer.camera.getPickRay(e.position)!;
        const entity = this.viewer.scene.imageryLayers.pickImageryLayerFeatures(ray, this.viewer.scene);
        if (entity) {
          const popupContent = document.getElementById("map_cesium_popup_content")!;
          const popupDiv = popupContent.parentElement;
          if (popupDiv) {
            const entity_x = e.position.x;
            const entity_y = e.position.y

            //hide popup while waiting for the content to load
            popupDiv.style.display = 'none';

            entity?.then(e => {
              //write description text to popup
              popupContent.innerHTML = e[0].description!;
              popupDiv.style.left = (entity_x - 58) + 'px';
              popupDiv.style.top = (entity_y - 78) + 'px';
              popupDiv.style.display = 'block';
            });
          }
        }
      }, ScreenSpaceEventType.LEFT_CLICK);

      //Hide the popup
      cesiumEventHandler.setInputAction((e: any) => {
        const popup = document.getElementById("cesium_popup_div")!;
        popup.style.display = 'none';
      }, ScreenSpaceEventType.RIGHT_DOWN);
    }
  }


  private addUpdateBaseLayers(layers: Layer[]) {
    /** if length of layers fom LayersService has changed add new layers */
    if (layers.length > 0) {
      if (layers.length !== this.mapSvc.getAll2DLayersSize('baselayers')) {
        this.add2DBaseLayers(layers);
      } else {
        /** if layers already on the map - length not changed - update them */
        this.update2DBaseLayers(layers);
      }
    }
  }

  private add2DBaseLayers(layers: Layer[]) {
    if (layers.length > 0) {
      // set only one visible at start
      const visiblelayers = layers.filter(l => l.visible === true);
      if (visiblelayers.length === 0) {
        layers[0].visible = true;
      } else if (visiblelayers.length > 1) {
        layers.forEach(l => l.visible = false);
        layers[0].visible = true;
      }
      this.mapSvc.set2DUkisLayers(layers, 'baselayers');
    }
  }

  private update2DBaseLayers(layers: Layer[]) {
    this.mapSvc.update2DLayerVisibility(layers, 'baselayers');
  }

  private addUpdateTerrainLayers(layers: Layer[]) {
    /** if length of layers fom LayersService has changed add new layers */
    if (layers.length > 0) {
      /* if (layers.length !== this.mapSvc.get3DLayersSize('baselayers')) {
        this.addTerrainLayers(layers);
      } else { */
      /** if layers already on the map - length not changed - update them */
      this.mapSvc.update3DLayerVisibility(layers, 'baselayers');
      //}
    }
  }

  private addTerrainLayers(layers: Layer[]) {
    if (layers.length > 0) {
      // set only one visible at start
      const visiblelayers = layers.filter(l => l.visible === true);
      if (visiblelayers.length === 0) {
        layers[0].visible = true;
      } else if (visiblelayers.length > 1) {
        layers.forEach(l => l.visible = false);
        layers[0].visible = true;
      }
      this.mapSvc.set3DUkisLayers(layers, 'baselayers');
    }
  }

  private addUpdate2DLayers(layers: Layer[], filtertype: Tgroupfiltertype) {

    /** if length of layers (visible) has changed add new layers */
    if (layers.length !== this.mapSvc.getAll2DLayersSize(filtertype)) {
      this.addLayers(layers, filtertype);
    } else {
      /** if layers already on the map - length not changed - update them */
      this.updateLayers(layers, filtertype);
    }
  }

  private addLayers(layers: Layer[], filtertype: Tgroupfiltertype) {
    this.mapSvc.set2DUkisLayers(layers, filtertype);
  }

  private updateLayers(layers: Layer[], filtertype: Tgroupfiltertype) {
    // handle layer Visible change
    this.mapSvc.update2DLayerVisibility(layers, filtertype);
    this.mapSvc.update2DLayerOpacity(layers, filtertype);
    this.mapSvc.update2DLayerZIndex(layers, filtertype);
    this.mapSvc.updateDataSourceZIndex(layers, filtertype);

  }

  private addUpdate3DLayers(layers: Layer[], filtertype: Tgroupfiltertype) {

    /** if length of layers (visible) has changed add new layers */
    if (layers.length !== this.mapSvc.get3DLayersSize(filtertype)) {
      this.add3DLayers(layers, filtertype);
    } else {
      /** if layers already on the map - length not changed - update them */
      this.update3DLayers(layers, filtertype);
    }
  }

  private add3DLayers(layers: Layer[], filtertype: Tgroupfiltertype) {
    this.mapSvc.set3DUkisLayers(layers, filtertype);
  }

  private update3DLayers(layers: Layer[], filtertype: Tgroupfiltertype) {
    // handle layer Visible change
    this.mapSvc.update3DLayerVisibility(layers, filtertype);
    this.mapSvc.update3DLayerOpacity(layers, filtertype);
  }

  closeCesiumPopup() {
    const popup = document.getElementById("cesium_popup_div")!;
    popup.style.display = 'none';
  }

}

