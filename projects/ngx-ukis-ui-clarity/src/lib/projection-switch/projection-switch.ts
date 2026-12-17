import { Component, OnInit, ChangeDetectionStrategy, input } from '@angular/core';
import { Subscription } from 'rxjs';
import { MapOlService } from '@dlr-eoc/map-ol';

import { IProjDef, MapStateService } from '@dlr-eoc/services-map-state';

import { ClarityIcons, eyeIcon, eyeHideIcon } from '@clr/angular/icon';

import { ClrIcon } from '@clr/angular';
ClarityIcons.addIcons(...[eyeIcon, eyeHideIcon]);

@Component({
  selector: 'ngx-ukis-projection-switch',
  styleUrl: './projection-switch.scss',
  templateUrl: './projection-switch.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [
    ClrIcon
  ]
})
export class ProjectionSwitchComponent implements OnInit {
  readonly mapSvc = input.required<MapOlService>();
  readonly mapState = input.required<MapStateService>();
  readonly projList = input.required<IProjDef[]>({ alias: 'projectionList' });
  readonly fitViewToNewExtent = input<boolean | undefined>(false);
  readonly setViewExtent = input<boolean | undefined>(true);
  subscription!: Subscription;
  selectedProj!: IProjDef;
  constructor() { }

  ngOnInit() {
    const projList = this.projList();
    if (projList[0]) {
      this.setNewProjection(projList[0]);
    }
  }

  /** if you setProjection is used only with epsg code sting - register Projection have to be called first! */
  setNewProjection(projection: IProjDef) {
    const currentEpsg = this.mapSvc().getProjection().getCode();
    if (currentEpsg !== projection.code) {
      this.mapState().setProjection(projection, 'user', { fitToProjectionExtent: this.fitViewToNewExtent(), viewSetExtent: this.setViewExtent() });
    }
    this.selectedProj = projection;
  }
}


