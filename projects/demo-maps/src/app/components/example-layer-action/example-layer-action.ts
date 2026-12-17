import { Component, effect, input, model } from '@angular/core';
import { ClrCommonFormsModule, ClrRangeModule } from '@clr/angular';
import { CustomLayer } from '@dlr-eoc/services-layers';

@Component({
  imports: [ClrRangeModule, ClrCommonFormsModule],
  selector: 'app-example-layer-action',
  styleUrl: './example-layer-action.scss',
  templateUrl: './example-layer-action.html',
})
export class ExampleLayerAction {
  // layer is merged here from checkIsComponentItem ngx-ukis-ui-clarity/src/lib/layerentry/layerentry.ts
  layer = input<CustomLayer>()
  layerChange = effect(() => {
    this.setRadius();
  });

  // dynamic component uses valueChange for the output so use different name here!
  value = model<number>()
  valueUpdate = effect(() => {
    this.setRadius()
  });


  constructor() { }

  setRadius = () => {
    const value = this.value();
    const layer = this.layer()
    if (layer && layer.custom_layer) {
      layer.custom_layer.setRadius(value);
    }
  }

  changeValue(event: Event) {
    const target = (event?.target as HTMLInputElement);
    const value = parseInt(target.value, 10);
    this.value.set(value);
  }
}
