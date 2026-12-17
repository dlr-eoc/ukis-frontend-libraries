import { ComponentFixture, TestBed } from '@angular/core/testing';

import { LayerentryGroupComponent } from './layerentry-group';
import { LayerentryComponent } from '../layerentry/layerentry';

import { ClarityModule } from '@clr/angular';
import { FormsModule } from '@angular/forms';
import { Layer, LayerGroup, LayersService } from '@dlr-eoc/services-layers';

import { MapStateService } from '@dlr-eoc/services-map-state';
import { ReversePipe, ItemsFilterPipe } from '@dlr-eoc/ngx-ukis-utilities';
import { DragDropModule } from '@angular/cdk/drag-drop';

describe('LayerentryGroupComponent', () => {
  let component: LayerentryGroupComponent;
  let fixture: ComponentFixture<LayerentryGroupComponent>;
  let layersSvc: LayersService;
  let mapStateSvc: MapStateService;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [ClarityModule, FormsModule, DragDropModule, LayerentryGroupComponent, LayerentryComponent, ReversePipe, ItemsFilterPipe],
      providers: [LayersService, MapStateService]
    }).compileComponents();
  });

  beforeEach(async () => {
    fixture = TestBed.createComponent(LayerentryGroupComponent);
    component = fixture.componentInstance;
    layersSvc = TestBed.inject(LayersService);
    mapStateSvc = TestBed.inject(MapStateService);

    const layer = new Layer({
      type: 'wms',
      name: 'test layer',
      id: 'test_layer',
      expanded: true
    });

    const group = new LayerGroup({
      filtertype: 'Overlays',
      id: 'Overlays_group',
      name: 'Overlays',
      layers: [layer]

    });
    fixture.componentRef.setInput('group', group);
    fixture.componentRef.setInput('layersSvc', layersSvc);
    fixture.componentRef.setInput('mapState', mapStateSvc);
    fixture.componentRef.setInput('layerGroups', [group]);
    fixture.detectChanges();
    await fixture.whenStable();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('should have input layersSvc', () => {
    expect(component.layersSvc() instanceof LayersService).toBeTruthy();
  });

  it('should have input mapState', () => {
    expect(component.mapState() instanceof MapStateService).toBeTruthy();
  });

  it('should have input group', () => {
    expect(component.group() instanceof LayerGroup).toBeTruthy();
  });

  it('should get openAllLayersProperties from the expanded Layers', () => {
    /** test_layer is expanded */
    expect(component.openAllLayersProperties).toBe(true);
  });
});

