import {
  ChangeDetectionStrategy,
  Component,
  input,
  OnInit,
} from "@angular/core";

// imports only for typings...
import { Layer, LayerGroup } from "@dlr-eoc/services-layers";
import { MapStateService } from "@dlr-eoc/services-map-state";
import { LayersService } from "@dlr-eoc/services-layers";
import {
  CdkDrag,
  CdkDragDrop,
  CdkDragHandle,
  CdkDropList,
  moveItemInArray,
} from "@angular/cdk/drag-drop";
import {
  DynamicComponent,
  IDynamicComponent,
  ItemsFilterPipe,
  ReversePipe,
} from "@dlr-eoc/ngx-ukis-utilities";

import {
  arrowIcon,
  ClarityIcons,
  cogIcon,
  detailsIcon,
  eyeHideIcon,
  eyeIcon,
  folderIcon,
  folderOpenIcon,
  imageIcon,
  infoStandardIcon,
  trashIcon,
  zoomInIcon,
} from "@clr/angular/icon";
import { ClrCommonFormsModule, ClrIcon } from "@clr/angular";

import { LayerentryComponent } from "../layerentry/layerentry";
import { toObservable, toSignal } from "@angular/core/rxjs-interop";
import { switchMap } from "rxjs/internal/operators/switchMap";
import { of } from "rxjs/internal/observable/of";
import { map } from "rxjs/internal/operators/map";
ClarityIcons.addIcons(
  ...[
    folderIcon,
    folderOpenIcon,
    arrowIcon,
    eyeIcon,
    eyeHideIcon,
    cogIcon,
    imageIcon,
    infoStandardIcon,
    detailsIcon,
    zoomInIcon,
    trashIcon,
  ],
);

enum EactiveTabs {
  settings = "settings",
  legend = "legend",
  description = "description",
}
type TactiveTabs = keyof typeof EactiveTabs;

// Omit<Layer, 'legendImg' | 'action' | 'description'> & { legendImg: IDynamicComponent, action: IDynamicComponent, description: IDynamicComponent }
type DynamicComponentLayerGroup = LayerGroup & {
  legendImg?: IDynamicComponent;
  action?: IDynamicComponent;
  description?: IDynamicComponent;
};

@Component({
  selector: "ngx-ukis-layerentry-group",
  styleUrl: "./layerentry-group.scss",
  templateUrl: "./layerentry-group.html",
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [
    ClrIcon,
    ClrCommonFormsModule,
    CdkDropList,
    CdkDrag,
    LayerentryComponent,
    CdkDragHandle,
    ItemsFilterPipe,
    ReversePipe,
    DynamicComponent,
  ],
  host: {
    "[class.group-visible]": "group().visible",
    "[class]": "group().cssClass",
  },
})
export class LayerentryGroupComponent implements OnInit {
  readonly layersSvc = input.required<LayersService>();
  readonly mapState = input<MapStateService | undefined>(undefined);
  readonly group = input.required<LayerGroup>();
  readonly layerGroups = input.required<Array<Layer | LayerGroup>>();
  readonly groupSort = input<boolean | undefined>(true);
  readonly groupLayersSort = input<boolean | undefined>(true);

  public set openAllLayersProperties(value: boolean) {
    const group = this.group();
    if (group && group.layers.length) {
      group.layers.forEach((l) => (l.expanded = value));
    }
  }
  public get openAllLayersProperties() {
    const group = this.group();
    if (group && group.layers.length) {
      return group.layers.filter((l) => l.expanded === true).length ===
        group.layers.length;
    } else {
      return false;
    }
  }

  public activeTabs = {
    settings: false,
    legend: true,
    description: false,
  };

  public dynamicComponents: {
    legendImg: IDynamicComponent | null;
    action: IDynamicComponent | null;
    description: IDynamicComponent | null;
  } = { legendImg: null, action: null, description: null };

  constructor() {}

  ngOnInit() {
    const group = this.group();
    if (typeof group?.expanded === "object") {
      if (Object.keys(EactiveTabs).includes(group.expanded.tab)) {
        this.switchTab(group.expanded.tab as TactiveTabs);
        /** let the user reset the default open tab */
        if (group.expanded.expanded === false) {
          const tabKey = group.expanded.tab as TactiveTabs;
          this.activeTabs[tabKey] = false;
        }
      } else {
        this.setDefaultActiveTabs();
      }
    } else {
      this.setDefaultActiveTabs();
    }
  }

  readonly #epsg = toSignal(
    toObservable(this.mapState).pipe(
      switchMap((state) =>
        state
          ? state.getMapState().pipe(map((s) => s.proj?.epsg))
          : of(undefined)
      ),
    ),
  );

  private setDefaultActiveTabs() {
    if (!this.group()?.action) {
      this.activeTabs.settings = false;
    }
  }

  canZoomToGroup() {
    const group = this.group();
    const epsg = this.#epsg();
    return !!(
      (group.bbox && group.bbox.length >= 4) ||
      (group.nativeBbox && epsg === group.nativeBbox.epsg &&
        group.nativeBbox.bbox.length >= 4)
    );
  }

  /**
   * obj: {any| IDynamicComponent}
   */
  checkIsComponentItem(
    group: LayerGroup,
    compProp: keyof Pick<LayerGroup, "legendImg" | "action" | "description">,
  ): group is DynamicComponentLayerGroup {
    /**
     * TODO: This function is executed quite often!!! even if a user moves on tha map. Try to minimize work here or prevent calling it so often.
     *
     * creating new objects is needed to pass and change Inputs from the groups DynamicComponent to the dynamically created component bound on the layer.
     * There is a new object created to hold the component, inputs and outputs so the group can be passed to the inputs without adding it recursively to itself.
     */

    // https://stackoverflow.com/a/65347533/10850021
    const obj = group[compProp];
    let isComp = false;
    if (obj && typeof obj === "object") {
      if ("component" in obj) {
        const component = obj.component;

        if (!obj.inputs) {
          this.dynamicComponents[compProp] = {
            component: component,
            inputs: { group: group },
          };
        } else if (obj.inputs && !obj.inputs["group"]) {
          this.dynamicComponents[compProp] = {
            component: obj.component,
            // create a shallow copy of inputs so they are not changed on the original group
            // keep in mind changing some deeper properties will reflect to the original group!
            // https://2ality.com/2014/01/object-assign.html#2.3
            inputs: Object.assign({}, obj.inputs, { group: group }),
          };
        } else if (obj.inputs && obj.inputs["group"]) {
          this.dynamicComponents[compProp] = {
            component: obj.component,
            // create a shallow copy of inputs so they are not changed on the original group
            // keep in mind changing some deeper properties will reflect to the original group!
            // https://2ality.com/2014/01/object-assign.html#2.3
            inputs: Object.assign({}, obj.inputs),
          };
        }

        if (obj.outputs && this.dynamicComponents[compProp]) {
          // create a shallow copy of outputs so they are not changed on the original group
          // keep in mind changing some deeper properties will reflect to the original group!
          // https://2ality.com/2014/01/object-assign.html#2.3
          this.dynamicComponents[compProp].outputs = Object.assign(
            {},
            obj.outputs,
          );
        }
        isComp = true;
      }
    }
    return isComp;
  }

  checkBaselayer(group: LayerGroup) {
    if (group && group.filtertype === "Baselayers") {
      return true;
    } else {
      return false;
    }
  }

  checkClassHide(layer: Layer) {
    const hasHide = layer?.cssClass?.includes("hide") || false;
    return !hasHide;
  }

  getLayerName(group: LayerGroup) {
    if (group.displayName) {
      return group.displayName;
    } else {
      return group.name;
    }
  }

  setLayerGroupIndex(group: LayerGroup, dir: number | "up" | "down") {
    this.layersSvc().setGroupLayerIndex(group, dir);
  }

  setGroupLayersVisibility() {
    const group = this.group();
    group.visible = !group.visible;
    this.layersSvc().updateLayerGroup(group);
  }

  removeLayerGroup(group: LayerGroup) {
    this.layersSvc().removeLayerGroup(group);
  }

  zoomTo(group: LayerGroup) {
    const mapState = this.mapState();
    if (mapState) {
      const state = mapState.getMapState().value;
      if (group.bbox && group?.nativeBbox?.epsg !== state?.proj?.epsg) {
        mapState.setExtent(group.bbox);
      } else if (
        group.nativeBbox && group.nativeBbox.epsg === state?.proj?.epsg
      ) {
        mapState.setNativeExtent(group.nativeBbox.bbox);
      }
    }
  }

  layerUpdate(event: { layer: Layer }, group: LayerGroup) {
    const layer = event.layer;
    /** update event layer in the group... this is done by object reference!! */
    /* const updateLayerIndex = group.layers.findIndex(l => l.id === layer.id);
    if (updateLayerIndex !== -1) {
      group.layers[updateLayerIndex] = layer;
    } */
    this.layersSvc().updateLayerGroup(group);
  }

  showProperties() {
    this.group().expanded = !this.group().expanded;
  }

  switchTab(tabName: TactiveTabs, toggle = true) {
    for (const key of Object.keys(this.activeTabs) as TactiveTabs[]) {
      const isTabName = tabName === key;
      if (this.activeTabs[key] && toggle) {
        this.activeTabs[key] = false;
      } else {
        this.activeTabs[key] = isTabName;
      }
    }
  }

  showHideAllDetails() {
    if (this.openAllLayersProperties) {
      this.openAllLayersProperties = false;
      for (const key of Object.keys(this.activeTabs) as TactiveTabs[]) {
        this.activeTabs[key] = false;
      }
    } else {
      this.openAllLayersProperties = true;

      const group = this.group();
      if (group.legendImg) {
        this.switchTab("legend", false);
      } else if (group.description) {
        this.switchTab("description", false);
      } else if (group.action) {
        this.switchTab("settings", false);
      }
    }
  }

  isFirst(group: LayerGroup) {
    return this.layersSvc().isGroupFirst(
      group,
      this.layerGroups(),
      group.filtertype,
    );
  }

  isLast(group: LayerGroup) {
    return this.layersSvc().isGroupLast(
      group,
      this.layerGroups(),
      group.filtertype,
    );
  }

  // CDKDRagAndDrop -------------------------------------------------------------
  // https://material.angular.io/cdk/drag-drop/api
  drop(event: CdkDragDrop<Layer[]>) {
    const groupLayers = this.group().layers;
    const groupLeng = groupLayers.length;
    const fiteredLayers = event.container.data; // filtered by [cdkDropListData]
    const groupFiteredLeng = fiteredLayers.length;
    let previousIFinal, newIFinal;

    /**
     * calc index with pipe reverse order
     */
    if (groupLeng === groupFiteredLeng) {
      const previousIndex = groupLeng - event.previousIndex - 1;
      const newIndex = groupLeng - event.currentIndex - 1;
      previousIFinal = previousIndex;
      newIFinal = newIndex;
    } else {
      /**
       * If array is filtered get previousIndex by item.data and try to calculate ne index
       * get layers for cdk indexes - 'connect' 'event.container.data' and the original not filtered data
       */
      const newLayer = fiteredLayers[event.currentIndex];
      const previousIndex = groupLayers.findIndex((l) =>
        l.id === event.item.data.id
      );
      let newIndex = groupLayers.findIndex((l) => l.id === newLayer.id);

      // Item is not moved
      if (event.previousIndex === event.currentIndex) {
        newIndex = previousIndex;
      }

      previousIFinal = previousIndex;
      newIFinal = newIndex;
    }

    const group = this.group();
    moveItemInArray(group.layers, previousIFinal, newIFinal);
    this.layersSvc().updateLayerGroup(group);
  }
}
