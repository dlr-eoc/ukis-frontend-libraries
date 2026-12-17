import { ComponentFixture, TestBed } from '@angular/core/testing';

import { BaseLayerControlComponent } from './base-layer-control';
import { ReversePipe } from '@dlr-eoc/ngx-ukis-utilities';
import { Layer, LayersService } from '@dlr-eoc/services-layers';


import { MapStateService } from '@dlr-eoc/services-map-state';
import { Component, Injectable, ChangeDetectionStrategy, input } from '@angular/core';
import { of } from 'rxjs';
import { RasterLayer } from '@dlr-eoc/services-layers';
import { LayerGroup } from '@dlr-eoc/services-layers';

/**
 * this service extends the LayersService to mimik its behaviour. The getLayerGroups function is overwritten to
 * get test data for following tests.
 */
@Injectable()
class MockLayersService extends LayersService {

  override getLayerGroups() {
    const l = new RasterLayer(
      {
        url: 'blabl',
        name: 'name',
        id: '5',
        type: 'wms',
        filtertype: 'Baselayers'
      }
    );
    const group = new LayerGroup({
      id: 'g',
      name: 'Test',
      layers: [l],
      filtertype: 'Baselayers'
    });
    return of([group]);
  }
}



describe('BaseLayerControlComponent', () => {
  let component: BaseLayerControlComponent;
  let fixture: ComponentFixture<BaseLayerControlComponent>;
  let layersSvc: LayersService;
  let mapStateSvc: MapStateService;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [BaseLayerControlComponent, ReversePipe, MockLayerentryGroupComponent, MockLayerentryComponent],
      providers: [
        { provide: LayersService, useClass: MockLayersService },
        MapStateService
      ]
    }).compileComponents();
  });

  beforeEach(async () => {
    fixture = TestBed.createComponent(BaseLayerControlComponent);
    component = fixture.componentInstance;
    layersSvc = new MockLayersService(); // TestBed.inject(MockLayersService);
    mapStateSvc = TestBed.inject(MapStateService);

    // as we use a input and do not inject the service, we need to instantiate a service here.
    fixture.componentRef.setInput('layersSvc', layersSvc);
    fixture.componentRef.setInput('mapStateSvc', mapStateSvc);

    fixture.detectChanges();
    
    await fixture.whenStable();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('should have input layersSvc', () => {
    expect(component.layersSvc() instanceof LayersService).toBeTruthy();
  });

  it('should have input mapStateSvc', () => {
    expect(component.mapStateSvc() instanceof MapStateService).toBeTruthy();
  });

  it('should have 1 children of ukis-layerentry-group', () => {
    fixture.detectChanges();
    const element = fixture.debugElement.nativeElement.querySelectorAll('ngx-ukis-layerentry-group');
    expect(element.length).toEqual(1);

  });

  it('should have 0 children of ukis-layerentry', () => {
    fixture.detectChanges();

    const element = fixture.debugElement.nativeElement.querySelectorAll('ngx-ukis-layerentry');
    expect(element.length).toEqual(0);

  });
});

/**
 * to make testing easier, and only test base-layer-control use a Mock of LayerentryComponent
 * and give its selector
 */
@Component({
  selector: 'ukis-layerentry',
  changeDetection: ChangeDetectionStrategy.Eager,
  template: ''
})
class MockLayerentryComponent {
  readonly layersSvc = input.required<LayersService>();
  readonly mapState = input<MapStateService | undefined>(undefined);
  readonly layer = input.required<Layer>();

  readonly group = input<LayerGroup | undefined>(undefined);
  readonly layerGroups = input<LayerGroup[] | undefined>(undefined);
  readonly openProperties = input(false, { alias: 'expanded' });
  readonly expandable = input(true);
}


/**
 * to make testing easier, and only test base-layer-control use a Mock of LayerentryGroupComponent
 * and give its selector
 */
@Component({
  selector: 'ukis-layerentry-group',
  changeDetection: ChangeDetectionStrategy.Eager,
  template: ''
})
class MockLayerentryGroupComponent {
  readonly layersSvc = input.required<LayersService>();
  readonly mapState = input<MapStateService | undefined>(undefined);
  readonly group = input.required<LayerGroup>();
  readonly layerGroups = input.required<LayerGroup[]>();
}

