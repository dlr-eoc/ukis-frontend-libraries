import {
  Component, OnInit, ChangeDetectionStrategy, input, output, effect, untracked
} from '@angular/core';
import { IDynamicComponent, DynamicComponent } from '@dlr-eoc/ngx-ukis-utilities';

// imports only for typings...
import {
  LayerGroup, Layer, RasterLayer, LayersService, WmsLayer, WmtsLayer
} from '@dlr-eoc/services-layers';
import { MapStateService } from '@dlr-eoc/services-map-state';

import { ClarityIcons, angleIcon, arrowIcon, circleIcon, dotCircleIcon, eyeIcon, eyeHideIcon, cogIcon, imageIcon, infoStandardIcon, zoomInIcon, trashIcon } from '@clr/angular/icon';
import { NgClass, NgStyle } from '@angular/common';
import { ClrIcon, ClrCommonFormsModule, ClrRangeModule, ClrSelectModule } from '@clr/angular';
import { FormsModule } from '@angular/forms';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { switchMap } from 'rxjs/internal/operators/switchMap';
import { map } from 'rxjs/internal/operators/map';
import { of } from 'rxjs/internal/observable/of';
ClarityIcons.addIcons(...[angleIcon, arrowIcon, circleIcon, dotCircleIcon, eyeIcon, eyeHideIcon, cogIcon, imageIcon, infoStandardIcon, zoomInIcon, trashIcon]);

enum EactiveTabs {
  settings = 'settings',
  legend = 'legend',
  description = 'description',
}
type TactiveTabs = keyof typeof EactiveTabs;

type DynamicComponentLayer = Layer & {
  legendImg?: IDynamicComponent;
  action?: IDynamicComponent;
  description?: IDynamicComponent;
}

@Component({
  selector: 'ngx-ukis-layerentry',
  styleUrl: './layerentry.scss',
  templateUrl: './layerentry.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  host: {
    '[class.layer-visible]': 'layer().visible',
    '[class]': 'layer().cssClass',
  },
  imports: [NgClass, ClrIcon, NgStyle, ClrCommonFormsModule, ClrRangeModule, FormsModule, ClrSelectModule, DynamicComponent]
})
export class LayerentryComponent implements OnInit {
  readonly layersSvc = input.required<LayersService>();
  readonly layer = input.required<Layer>();
  readonly mapState = input<MapStateService>();

  readonly group = input<LayerGroup>();
  readonly layerGroups = input<Array<Layer | LayerGroup>>();
  /** one-way input, written through to `layer.expanded` (replaces the old setter) */
  readonly expanded = input<boolean>();
  readonly expandable = input(true);
  readonly sorting = input<boolean | undefined>(true);

  readonly update = output<{ layer: Layer }>();

  public activeTabs = {
    settings: false,
    legend: true,
    description: false
  };

  public hasTabsbody = true;

  public dynamicComponents: {
    legendImg: IDynamicComponent | null
    action: IDynamicComponent | null
    description: IDynamicComponent | null
  } = { legendImg: null, action: null, description: null };

  constructor() {
    // runs only when the `expanded` input changes.
    // The layer is read untracked so swapping the layer doesn't re-apply the value.
    effect(() => {
      this.expanded();
      untracked(() => this.applyExpandedInput());
    });
  }

  private applyExpandedInput() {
    const value = this.expanded();
    if (value !== undefined) {
      this.layer().expanded = value;
    }
  }

  readonly #epsg = toSignal(
    toObservable(this.mapState).pipe(
      switchMap(state => state ? state.getMapState().pipe(map(s => s.proj?.epsg)) : of(undefined))
    )
  );

  /**
   * Replaces the old `expanded` getter. Reads `layer.expanded` live on every call.
   */
  isExpanded(): boolean {
    const layerExpanded = this.layer().expanded;
    if (typeof layerExpanded === 'boolean') {
      return layerExpanded;
    } else {
      return layerExpanded?.expanded || false;
    }
  }

  /**
   * Check if the compProp on the layer is a dynamic Component, if yes pass it to `<ukis-dynamic-component>` so the component from the layer can be inserted here.
   */
  checkIsComponentItem(layer: Layer, compProp: keyof Pick<Layer, 'legendImg' | 'action' | 'description'>): layer is DynamicComponentLayer {
    /**
     * TODO: This function is executed quite often!!! even if a user moves on tha map. Try to minimize work here or prevent calling it so often.
     *
     * creating new objects is needed to pass and change Inputs from the layers DynamicComponent to the dynamically created component bound on the layer.
     * There is a new object created to hold the component, inputs and outputs so the layer can be passed to the inputs without adding it recursively to itself.
     **/

    // https://stackoverflow.com/a/65347533/10850021
    const obj = layer[compProp];
    let isComp = false;
    if (obj && typeof obj === 'object') {
      if ('component' in obj) {
        const component = obj.component;

        if (!obj.inputs) {
          this.dynamicComponents[compProp] = {
            component: component,
            inputs: { layer: layer }
          }

        } else if (obj.inputs && !obj.inputs['layer']) {
          this.dynamicComponents[compProp] = {
            component: obj.component,
            // create a shallow copy of inputs so they are not changed on the original layer
            // keep in mind changing some deeper properties will reflect to the original layer!
            // https://2ality.com/2014/01/object-assign.html#2.3
            inputs: Object.assign({}, obj.inputs, { layer: layer })
          };

        } else if (obj.inputs && obj.inputs['layer']) {
          this.dynamicComponents[compProp] = {
            component: obj.component,
            // create a shallow copy of inputs so they are not changed on the original layer
            // keep in mind changing some deeper properties will reflect to the original layer!
            // https://2ality.com/2014/01/object-assign.html#2.3
            inputs: Object.assign({}, obj.inputs)
          };
        }

        if (obj.outputs && this.dynamicComponents[compProp]) {
          // create a shallow copy of outputs so they are not changed on the original layer
          // keep in mind changing some deeper properties will reflect to the original layer!
          // https://2ality.com/2014/01/object-assign.html#2.3
          this.dynamicComponents[compProp].outputs = Object.assign({}, obj.outputs);
        }
        isComp = true;
      }
    }
    return isComp;
  }

  getLayerName(layer: Layer) {
    if (layer.displayName) {
      return layer.displayName;
    } else {
      return layer.name;
    }
  }

  ngOnInit() {
    // effects run after ngOnInit, so apply the input here to keep the old ordering
    this.applyExpandedInput();

    const layer = this.layer();
    if (typeof layer.expanded === 'object') {
      if (Object.keys(EactiveTabs).includes(layer.expanded.tab)) {
        this.switchTab(layer.expanded.tab as TactiveTabs);
        /** let the user reset the default open tab */
        if (layer.expanded.expanded === false) {
          const tabKey = layer.expanded.tab as TactiveTabs;
          this.activeTabs[tabKey] = false;
        }
      } else {
        this.setDefaultActiveTabs();
      }
    } else {
      this.setDefaultActiveTabs();
    }

    if (layer.filtertype === 'Baselayers' && !layer.legendImg && !layer.description && !layer.action && !layer.actions && !layer.styles) {
      this.hasTabsbody = false;
    }
  }

  private setDefaultActiveTabs() {
    const layer = this.layer();
    if (!layer.legendImg) {
      this.switchTab('description');
    }

    if (!layer.legendImg && !layer.description) {
      this.switchTab('settings');
    }
  }

  /** was a field updated as a side effect of the getter, now computed live (the projection can change) */
  canZoomToLayer() {
    const layer = this.layer();
    const epsg = this.#epsg();
    return !!((layer.bbox && layer.bbox.length >= 4) || (layer.nativeBbox && epsg === layer.nativeBbox.epsg && layer.nativeBbox.bbox.length >= 4));
  }

  /**
   * show or hide the layer
   */
  setLayerVisibility(selectedLayer: Layer, group?: LayerGroup) {
    const layersSvc = this.layersSvc();
    if (!group) {
      if (selectedLayer.filtertype === 'Baselayers') {
        selectedLayer.visible = !selectedLayer.visible;
        const filterdlayers = this.layerGroups()?.filter((l) => l.filtertype === 'Baselayers');
        if (filterdlayers) {
          for (const layer of filterdlayers) {
            if (layer instanceof Layer && layer.id !== selectedLayer.id) {
              layer.visible = !selectedLayer.visible;
              layersSvc.updateLayer(layer, layer.filtertype || 'Baselayers');
            }
          }
        }
      } else {
        selectedLayer.visible = !selectedLayer.visible;
        layersSvc.updateLayer(selectedLayer, selectedLayer.filtertype || 'Layers'); // TODO check for baselayers!!!!!!
      }
    } else {
      if (group.layers.length > 0) {
        /** "radio" for Baselayers */
        if (group.filtertype === 'Baselayers') {
          for (const layer of group.layers) {
            layer.visible = layer === selectedLayer;
          }
          this.update.emit({ layer: this.layer() });
          /** "checkbox" for all other layers */
        } else {
          const tempGroupVisible = group.visible;
          /** change visibility of the selected layer */
          selectedLayer.visible = !selectedLayer.visible;

          /** check if group visibility has changed */
          if (tempGroupVisible !== group.visible) {
            this.update.emit({ layer: this.layer() });
          } else {
            /** If the visibility of the group don't changes update only the layer  */
            layersSvc.updateLayer(selectedLayer, selectedLayer.filtertype || 'Layers');
          }
        }
      }
    }
  }

  setLayerIndex(layer: Layer, dir: 'up' | 'down', group?: LayerGroup) {
    if (group) {
      this.layersSvc().setLayerIndexInGroup(layer, dir, group);
    } else {
      this.layersSvc().setGroupLayerIndex(layer, dir);
    }
  }

  /**
   * remove the Layer if possible
   */
  removeLayer(selectedLayer: Layer, group?: LayerGroup) {
    if (group) {
      this.layersSvc().removeLayerFromGroup(selectedLayer, group);
    } else {
      this.layersSvc().removeLayer(selectedLayer, selectedLayer.filtertype);
    }
  }

  zoomTo(layer: Layer) {
    const mapState = this.mapState();
    if (mapState) {
      const state = mapState.getMapState().value;
      if (layer.bbox && layer?.nativeBbox?.epsg !== state?.proj?.epsg) {
        mapState.setExtent(layer.bbox);
      } else if (layer.nativeBbox && layer.nativeBbox.epsg === state?.proj?.epsg) {
        mapState.setNativeExtent(layer.nativeBbox.bbox);
      }
    }
  }

  setLayerOpacity(layer: Layer) {
    if (!this.group()) {
      this.layersSvc().updateLayer(layer, layer.filtertype || 'Layers'); // TODO check for baselayers!!!!!!
    } else {
      this.update.emit({ layer });
    }
  }

  checkBaselayer(layer: Layer, group?: LayerGroup) {
    return layer.filtertype === 'Baselayers' || !!group && group.filtertype === 'Baselayers';
  }

  /**
   * is expandable if layer has legend, description or opacity can be changed
   */
  is_expandable() {
    const group = this.group();
    if (group) {
      return !this.layer().legendImg && group.filtertype === 'Baselayers';
    } else {
      return !this.hasTabsbody;
    }
  }

  showProperties() {
    if (!this.is_expandable()) {
      this.layer().expanded = !this.isExpanded();
    }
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

  hasActiveTabs() {
    return Object.values(this.activeTabs).filter(v => v).length > 0;
  }

  isSelectedStyle(styleName: string): boolean {
    const layer = this.layer();
    if (layer instanceof WmsLayer) {
      return layer.params.STYLES === styleName;
    } else if (layer instanceof WmtsLayer) {
      return layer.params.style === styleName;
    } else {
      // TODO: how to compare styles for vector layers and custom layers?
      return false;
    }
  }

  executeChangeStyle(evt: Event) {
    const newStyleName = (evt.target as HTMLInputElement).value;
    const layer = this.layer() as RasterLayer;
    if (layer.styles) {
      const newStyle = layer.styles.find(s => s.name === newStyleName);
      if (newStyle) {
        layer.legendImg = newStyle.legendURL;
        if (layer instanceof WmsLayer) {
          layer.params.STYLES = newStyle.name;
        } else if (layer instanceof WmtsLayer) {
          layer.params.style = newStyle.name;
        }
        this.layersSvc().updateLayer(layer, layer.filtertype);
      }
    }
  }

  isFirst(layer: Layer) {
    const group = this.group();
    if (group) {
      return this.layersSvc().isGroupFirst(layer, group.layers);
    } else {
      return this.layersSvc().isGroupFirst(layer, undefined, layer.filtertype);
    }
  }

  isLast(layer: Layer) {
    const group = this.group();
    if (group) {
      return this.layersSvc().isGroupLast(layer, group.layers);
    } else {
      return this.layersSvc().isGroupLast(layer, undefined, layer.filtertype);
    }
  }

  getExpandShape() {
    return this.isExpanded() ? { transform: 'rotate(180deg)' } : { transform: 'rotate(90deg)' };
  }
}