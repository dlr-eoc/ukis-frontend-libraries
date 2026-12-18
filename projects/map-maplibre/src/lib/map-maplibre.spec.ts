import { ComponentFixture, TestBed } from "@angular/core/testing";

import { MapMaplibreComponent } from "./map-maplibre";
import { MapMaplibreService } from "./map-maplibre-svc";
import { MapStateService } from "@dlr-eoc/services-map-state";
import { LayersService } from "@dlr-eoc/services-layers";
import { Map } from "maplibre-gl";
import { EocBasemapTile, OsmTileLayer, EocBaseoverlayTile } from "@dlr-eoc/base-layers-raster";
import { getRotation, getUkisLayerIDs } from "./maplibre.helpers";


function addSomeLayers(component: MapMaplibreComponent, mapSvc: MapMaplibreService) {
  /*
   * Unfortunately, component.subscribeToLayers() does not work in the test, so we have to add the layers manually instead of using layersSvc.
   */
  /**
   * baseLayers.forEach(l => {
        component.layersSvc.addLayer(l, 'Baselayers');
      });
   */

  const layers = [new OsmTileLayer(), new EocBaseoverlayTile(), new EocBasemapTile()];
  //@ts-ignore use of private function
  component.addUpdateLayers(layers.filter(l => mapSvc.layerIsSupported(l)), 'Layers');

  // mapSvc.setUkisLayers(baseLayers, 'Baselayers', component.map);
  return {
    layers
  };
}

function waitForMapLoad(map: Map): Promise<void> {
  if (map.loaded()) {
    return Promise.resolve();
  }

  return new Promise((resolve, reject) => {
    map.once("load", () => resolve());
    map.once("error", event => reject(event.error ?? event));
  });
}

/**
 *  Unfortunately running tests in watch with edit does not work
 *
 * -> Async function did not complete within 5000ms
 */
describe("MapMaplibreComponent", () => {
  let component: MapMaplibreComponent;
  let fixture: ComponentFixture<MapMaplibreComponent>;
  let mapSvc: MapMaplibreService;
  const mapSize = [1024, 768];

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [MapMaplibreComponent],
      providers: [
        MapMaplibreService,
        { provide: LayersService, useClass: LayersService },
        { provide: MapStateService, useClass: MapStateService },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(MapMaplibreComponent);
    component = fixture.componentInstance;
    fixture.componentRef.setInput('layersSvc', new LayersService());
    fixture.componentRef.setInput('mapState', new MapStateService());
    mapSvc = TestBed.inject(MapMaplibreService);

    // Use it to trigger lifecycle hooks and update the template. The first call typically runs ngOnInit() and renders the component.
    fixture.detectChanges();

    component.map._container.style.height = `${mapSize[1]}px`;
    component.map._container.style.width = `${mapSize[0]}px`;
    component.map.resize();
    fixture.detectChanges();

    // https://github.com/maplibre/maplibre-gl-js/discussions/2193
    await waitForMapLoad(component.map);

    // Use it when the component has asynchronous work that Angular tracks—such as certain promises, timers, or scheduled tasks—and you need to wait for that work to settle.
    await fixture.whenStable();
  });

  it("should create", () => {
    expect(component).toBeTruthy();
  });

  it("should have a map and the map should be the same as from the mapSvc", () => {
    expect(component.map instanceof Map).toBeTruthy();
    expect(mapSvc.map.getValue()?._mapId).toBe(component.map._mapId);
  });

  it("should set mapstate rotation", () => {
    //set rotation to 90°
    component.mapStateSvc().setRotation(90);
    expect(getRotation(component.map)).toEqual(90);
  });

  it("should set mapstate view angle", () => {
    //set view angle to 45°
    component.mapStateSvc().setViewAngle(45);
    expect(component.map.getPitch()).toEqual(45);
  });

  it("should apply the latest map state queued before the initial state is applied", () => {
    component['initialMapStateSet'] = false;

    component.mapStateSvc().setMapState({
      zoom: 7,
      center: { lat: 41, lon: 12 },
      rotation: 30,
      viewAngle: 40
    });

    component['updateMapSize']();

    expect(component.map.getZoom()).toEqual(7);
    expect(component.map.getCenter().lat).toEqual(41);
    expect(component.map.getCenter().lng).toEqual(12);
    expect(component.map.getPitch()).toEqual(40);
    expect(getRotation(component.map)).toEqual(30);
  });

  it("should add/update Layers to the style", () => {
    const { layers } = addSomeLayers(component, mapSvc);
    const mapStyle = component.map.getStyle();

    fixture.detectChanges();

    expect(mapStyle.layers.length).toBe(layers.length);
    expect((mapStyle.metadata as any)[`ukis:LayersIDs`]).toEqual(
      layers.map((l) => l.id),
    );
  });

  it("should add/update layers and keep original stacking order", () => {
    const initialLayers = [
      new OsmTileLayer({ id: "order-a" }),
      new OsmTileLayer({ id: "order-b" }),
      new OsmTileLayer({ id: "order-c" }),
    ];
    component["addUpdateLayers"](initialLayers, "Layers");

    const updatedLayers = [
      initialLayers[2],
      new OsmTileLayer({ id: "order-d" }),
      initialLayers[0],
    ];
    component["addUpdateLayers"](updatedLayers, "Layers");

    expect(getUkisLayerIDs(component.map, "Layers")).toEqual(
      updatedLayers.map((layer) => layer.id),
    );
  });
});
