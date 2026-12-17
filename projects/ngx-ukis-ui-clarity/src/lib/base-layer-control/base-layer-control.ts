import { Component, OnInit, OnDestroy, ChangeDetectionStrategy, input } from '@angular/core';

import { LayersService } from '@dlr-eoc/services-layers';
import { MapStateService } from '@dlr-eoc/services-map-state';
import { LayerGroup, Layer } from '@dlr-eoc/services-layers';
import { Subscription } from 'rxjs';

import { LayerentryGroupComponent } from '../layerentry-group/layerentry-group';
import { LayerentryComponent } from '../layerentry/layerentry';
import { ReversePipe } from '@dlr-eoc/ngx-ukis-utilities';

@Component({
  selector: 'ngx-ukis-base-layer-control',
  styleUrl: './base-layer-control.scss',
  templateUrl: './base-layer-control.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [LayerentryGroupComponent, LayerentryComponent, ReversePipe]
})
export class BaseLayerControlComponent implements OnInit, OnDestroy {
  readonly layersSvc = input.required<LayersService>();
  readonly mapStateSvc = input<MapStateService | undefined>(undefined);

  layerGroupsSubscription!: Subscription;
  layersSubscription!: Subscription;
  layergroups: Array<Layer | LayerGroup>;


  constructor() {
    this.layergroups = [];
  }

  ngOnInit() {
    this.layerGroupsSubscription = this.layersSvc().getLayerGroups().subscribe((layergroups) => {
      this.layergroups = layergroups.filter((group) => group.filtertype === 'Baselayers');
      });
  }

  isLayerGroup(group: Layer | LayerGroup) {
    if (group instanceof LayerGroup) {
      return true;
    } else {
      return false;
    }
  }

  ngOnDestroy() {
    this.layerGroupsSubscription.unsubscribe();
  }

}

