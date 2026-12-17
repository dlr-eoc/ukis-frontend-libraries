import { ChangeDetectionStrategy, Component, effect, EventEmitter, input, model, output, signal, Input, Output } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { DynamicComponent, IDynamicComponent } from './dynamic-component';

@Component({
  selector: 'test-signal-target',
  template: `<span>{{ text() }}</span>`,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
class TestSignalComponent {
  readonly text = input<string>('default');
}

@Component({
  selector: 'test-legacy-target',
  template: `<span>{{ text }}</span>`,
})
class TestLegacyComponent {
  @Input() text = 'default';
  @Output() textChange = new EventEmitter<string>();
}

@Component({
  selector: 'test-signal-output-target',
  template: `<span>{{ text() }}</span>`,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
class TestSignalOutputComponent {
  readonly text = input<string>('default');
  readonly textChange = output<string>();

  emitNewValue(value: string) {
    this.textChange.emit(value);
  }
}

/** The `valueChange` output is created implicitly by the `value` model. */
@Component({
  selector: 'test-model-target',
  template: `<span>{{ value() }}</span>`,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
class TestModelTarget {
  readonly value = model<number>(1);

  setFromOutside(v: number) {
    this.value.set(v);
  }
}

/**
 * Same as TestModelTarget but declares a class field shadowing the implicit output name,
 * like an effect used as input-change hook (e.g. `valueChange = effect(() => ...)`).
 */
@Component({
  selector: 'test-shadowed-model-target',
  template: `<span>{{ value() }}</span>`,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
class TestShadowedModelTarget {
  readonly value = model<number>(1);
  valueChange = effect(() => this.value());

  setFromOutside(v: number) {
    this.value.set(v);
  }
}

/**
 * Mirrors ExampleLayerAction: a model input with an effect as input-change hook
 * (like `valueChange = effect(() => this.setRadius())`) plus a `layer` input.
 */
@Component({
  selector: 'test-radius-target',
  template: `<span>{{ value() }}</span>`,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
class TestRadiusTarget {
  readonly layer = input.required<{ tag: string }>();
  readonly value = model<number>();
  radiusHistory: number[] = [];

  vChange = effect(() => {
    this.setRadius();
  });

  setRadius = () => {
    const value = this.value();
    const layer = this.layer();
    if (layer && typeof value === 'number') {
      this.radiusHistory.push(value);
    }
  };
}

/** An output that is not tied to any input (e.g. `close` for a popup). */
@Component({
  selector: 'test-independent-output-target',
  template: `<span>{{ text() }}</span>`,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
class TestIndependentOutputTarget {
  readonly text = input<string>('default');
  readonly close = output<string>();

  doClose(value: string) {
    this.close.emit(value);
  }
}

describe('DynamicComponent', () => {
  let component: DynamicComponent;
  let fixture: ComponentFixture<DynamicComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [DynamicComponent],
    }).compileComponents();

    fixture = TestBed.createComponent(DynamicComponent);
    component = fixture.componentInstance;
    await fixture.whenStable();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('should set signal inputs (input()) on the dynamically created component', () => {
    const dynamic: IDynamicComponent = {
      component: TestSignalComponent,
      inputs: { text: 'signal-value' },
    };
    fixture.componentRef.setInput('dynamicComponent', dynamic);
    fixture.detectChanges();

    const target = component.componentRef?.instance as TestSignalComponent;
    expect(target.text()).toBe('signal-value');
  });

  it('should still set @Input() properties on the dynamically created component', () => {
    const dynamic: IDynamicComponent = {
      component: TestLegacyComponent,
      inputs: { text: 'legacy-value' },
    };
    fixture.componentRef.setInput('dynamicComponent', dynamic);
    fixture.detectChanges();

    const target = component.componentRef?.instance as TestLegacyComponent;
    expect(target.text).toBe('legacy-value');
  });

  it('should call IDynamicComponent.outputs when a <input>Change EventEmitter emits', async () => {
    const received: string[] = [];
    const dynamic: IDynamicComponent = {
      component: TestLegacyComponent,
      inputs: { text: 'legacy-value' },
      outputs: { textChange: (value: string) => received.push(value) },
    };
    fixture.componentRef.setInput('dynamicComponent', dynamic);
    fixture.detectChanges();

    const target = component.componentRef?.instance as TestLegacyComponent;
    target.textChange.emit('updated');

    expect(received).toEqual(['updated']);
    expect(target.text).toBe('updated');
    await fixture.whenStable();
  });

  it('should call IDynamicComponent.outputs when a <input>Change signal output emits', async () => {
    const received: string[] = [];
    const dynamic: IDynamicComponent = {
      component: TestSignalOutputComponent,
      inputs: { text: 'signal-value' },
      outputs: { textChange: (value: string) => received.push(value) },
    };
    fixture.componentRef.setInput('dynamicComponent', dynamic);
    fixture.detectChanges();

    const target = component.componentRef?.instance as TestSignalOutputComponent;
    target.emitNewValue('updated');

    expect(received).toEqual(['updated']);
    expect(target.text()).toBe('updated');
    await fixture.whenStable();
  });

  it('should write the emitted value of an implicit model output into a WritableSignal', () => {
    const received = signal<number>(0);
    const dynamic: IDynamicComponent = {
      component: TestModelTarget,
      inputs: { value: 5 },
      outputs: { valueChange: received },
    };
    fixture.componentRef.setInput('dynamicComponent', dynamic);
    fixture.detectChanges();

    const target = component.componentRef?.instance as TestModelTarget;
    target.setFromOutside(7);

    expect(received()).toBe(7);
    /** two-way write-back to the inputs of the IDynamicComponent */
    expect(dynamic.inputs?.['value']).toBe(7);
  });

  it('should wire a model output even if the component shadows the output name with a field (e.g. an effect)', () => {
    const received = signal<number>(0);
    const dynamic: IDynamicComponent = {
      component: TestShadowedModelTarget,
      inputs: { value: 5 },
      outputs: { valueChange: received },
    };
    fixture.componentRef.setInput('dynamicComponent', dynamic);
    fixture.detectChanges();

    const target = component.componentRef?.instance as TestShadowedModelTarget;
    target.setFromOutside(9);

    expect(received()).toBe(9);
  });

  it('should wire outputs that are not tied to an input (e.g. close)', () => {
    const received = signal<string>('');
    const dynamic: IDynamicComponent = {
      component: TestIndependentOutputTarget,
      inputs: { text: 'x' },
      outputs: { close: received },
    };
    fixture.componentRef.setInput('dynamicComponent', dynamic);
    fixture.detectChanges();

    const target = component.componentRef?.instance as TestIndependentOutputTarget;
    target.doClose('bye');

    expect(received()).toBe('bye');
  });

  it('should run the child effect when the child model is set from within (slider flow)', async () => {
    const received = signal<number>(0);
    const layer = { tag: 'test-layer' };
    const dynamic: IDynamicComponent = {
      component: TestRadiusTarget,
      inputs: { value: 5, layer },
      outputs: { valueChange: received },
    };
    fixture.componentRef.setInput('dynamicComponent', dynamic);
    fixture.detectChanges();
    /** let the initial effect runs (and the write-back re-wiring) settle */
    await fixture.whenStable();
    fixture.detectChanges();

    const target = component.componentRef?.instance as TestRadiusTarget;
    /** simulate the slider: the model is set from inside the child */
    target.value.set(9);
    await fixture.whenStable();
    fixture.detectChanges();

    expect(received()).toBe(9);
    /** the child's own effect must have reacted to the model change */
    expect(target.radiusHistory).toContain(9);
  });

  it('should keep the child value when a new IDynamicComponent reference with a stale input arrives after an emit', async () => {
    const received = signal<number>(0);
    const layer = { tag: 'test-layer' };
    const original: IDynamicComponent = {
      component: TestRadiusTarget,
      inputs: { value: 5, layer },
      outputs: { valueChange: received },
    };
    fixture.componentRef.setInput('dynamicComponent', original);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const target = component.componentRef?.instance as TestRadiusTarget;
    target.value.set(9);
    await fixture.whenStable();
    fixture.detectChanges();

    /**
     * Simulates what layerentry does on a template re-render: a fresh copy of the
     * IDynamicComponent created from the original layer object, whose inputs.value
     * is still the initial 5.
     */
    const freshCopy: IDynamicComponent = {
      component: TestRadiusTarget,
      inputs: { value: 5, layer },
      outputs: { valueChange: received },
    };
    fixture.componentRef.setInput('dynamicComponent', freshCopy);
    await fixture.whenStable();
    fixture.detectChanges();

    expect(target.value()).toBe(9);
    expect(target.radiusHistory).toContain(9);
  });
});
