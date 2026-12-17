import {
  ChangeDetectionStrategy,
  Component,
  ComponentRef,
  DestroyRef,
  Directive,
  effect,
  inject,
  input,
  isSignal,
  output,
  reflectComponentType,
  Signal,
  Type,
  untracked,
  viewChild,
  ViewContainerRef,
  WritableSignal,
} from "@angular/core";


export interface IDynamicComponent {
  component: Type<any>;
  /**
   * Set on the dynamically created component via `ComponentRef.setInput`.
   *
   * A value is either
   * - a plain value: used as the initial value / updated when a new `IDynamicComponent` object is bound
   * - a `WritableSignal`: unwrapped and tracked, so the input follows the signal, and values emitted by
   *   the component (`<input>Change`) are written back with `set()`
   *   inputs: { test: MyWritableSignal }
   */
  inputs?: { [input: string]: any };
  /**
   * Handlers for the outputs of the dynamically created component.
   *
   * A `WritableSignal` registered as the handler of `<input>Change` (with a matching entry in `inputs`)
   * is bound two-way: its value is pushed to the input on every change, and emitted values are written back.
   */
  outputs?: {
    [outputName: string]: WritableSignal<any> | ((value: any) => void);
  };
}

@Directive({
  selector: "[ukisAddHost]",
})
export class ViewRefDirective {
  constructor(public viewContainerRef: ViewContainerRef) {}
}

@Component({
  selector: "ngx-ukis-dynamic-component",
  template: `<ng-template ukisAddHost></ng-template>`,
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [ViewRefDirective],
})
export class DynamicComponent {
  /**
   * Works with `[dynamicComponent]="comp"` and, together with `dynamicComponentChange`, with `[(dynamicComponent)]="comp"`.
   */
  readonly dynamicComponent = input<IDynamicComponent | undefined>(undefined);

  /**
   * Emits the (in place updated) `IDynamicComponent` when the bound component emitted a new value
   * for one of its inputs (`<input>Change`). Emits the SAME object reference, never a copy,
   * so a two-way binding does not push a copy back into `dynamicComponent` and reset the ownership state.
   */
  readonly dynamicComponentChange = output<IDynamicComponent>();

  private readonly ukisAddHost = viewChild.required(ViewRefDirective);

  componentRef?: ComponentRef<any>;

  /** subscriptions to the outputs of the bound component (OutputRef subscriptions are not rxjs Subscriptions) */
  private subs: { unsubscribe(): void }[] = [];

  /**
   * Input names the bound component has emitted a value for (a `model()` or an `<input>Change`
   * output). Once the component emits, the component OWNS that input.
   */
  private ownInputs = new Set<string>();

  /**
   * For each input the last value that came from the parent's definition (i.e. was applied via
   * `setInput`). A parent that re-creates the `IDynamicComponent` on re-render (e.g. `layerentry`
   * re-copies `layer.action`) keeps passing that value back; for an owned input it must not be
   * re-applied, or the component would be reset to its initial state.
   */
  private originValues: { [input: string]: any } = {};

  /** the component type currently bound on this host; a change re-creates the component and resets the ownership state */
  private lastComponent: Type<any> | undefined;

  constructor() {
    inject(DestroyRef).onDestroy(() => this.destroyComponent());

    effect(() => {
      const dc = this.dynamicComponent();
      const resolved = this.resolveInputs(dc);
      untracked(() => this.apply(dc, resolved));
    });
  }

  private resolveInputs(dc?: IDynamicComponent) {
    const values: { [input: string]: any } = {};
    const signalDriven = new Set<string>();
    if (!dc) return { values, signalDriven };

    for (const [name, value] of Object.entries(dc.inputs ?? {})) {
      if (isSignal(value)) {
        values[name] = value();
        signalDriven.add(name);
      } else {
        values[name] = value;
      }
    }
    for (const [outputName, handler] of Object.entries(dc.outputs ?? {})) {
      if (!outputName.endsWith("Change") || !isSignal(handler)) continue;
      const name = outputName.slice(0, -"Change".length);
      if (name in values) {
        values[name] = (handler as Signal<any>)();
        signalDriven.add(name);
      }
    }
    return { values, signalDriven };
  }

  private apply(dc: IDynamicComponent | undefined, resolved: ReturnType<DynamicComponent['resolveInputs']>) {
    if (!dc) {
      this.destroyComponent();
      return;
    }

    if (this.componentRef && this.lastComponent === dc.component) {
      // same type: unsubscribe before re-wiring, then update inputs/outputs
      this.unsubscribeOutputs();
    } else {
      // first run or a different component type: (re)create
      this.destroyComponent();
      const vcr = this.ukisAddHost().viewContainerRef;
      vcr.clear();
      this.componentRef = vcr.createComponent(dc.component);
      this.lastComponent = dc.component;
    }

    this.setInputOutputs(dc, resolved);
  }

  /**
   * Sets the inputs defined in IDynamicComponent and wires up its outputs.
   *
   * Inputs are set via `ComponentRef.setInput`, so both `input()` signal inputs and `@Input()`
   * properties on the dynamically created component are set (input aliases are resolved by name).
   *
   * There is no `ComponentRef` API for outputs, the instance is the access point. Outputs are
   * found by name on the instance (`EventEmitter` for @Output(), `OutputRef` for output()).
   * For the implicit `<input>Change` output of a `model()` input, the model signal itself (named
   * like the input) is the access point - it exposes `subscribe()`. This also works if the
   * component declares a class field shadowing the output name (e.g. an effect named `valueChange`).
   *
   * For an output `<input>Change` matching an input, the emitted value is written back to
   * `inputs` and the input, and the handler from `IDynamicComponent.outputs` is called.
   *
   * To reset the Inputs after the component was created, change to Object binding for the input 'dynamicComponent' in the parent which creates the dynamic component.
   * e.g.
   * this.Comp.inputs.test = 'value';
   * CustomLayer.action = this.Comp = Object.assign({}, this.Comp);
   *
   * @example
   * ```
   * const value = signal(15);
   * const comp: IDynamicComponent = {
   *   component: MyComponent,
   *   inputs: { value: value(), layer: myLayer },
   *   outputs: {
   *     valueChange: value,                 // WritableSignal -> value.set() is called on emit
   *     close: (val) => console.log(val),   // callback
   *   },
   * };
   * ```
   */
  private setInputOutputs(dc: IDynamicComponent, { values, signalDriven }: ReturnType<DynamicComponent['resolveInputs']>) {
  const ref = this.componentRef;
  if (!ref) return;

  // template names (aliases) of the inputs the component declares; this is what setInput resolves by
  const declared = new Set(
    reflectComponentType(dc.component)?.inputs.map(i => i.templateName) ?? []
  );

  Object.keys(values).forEach((inputName) => {
    // e.g. `layer` is passed by layerentry to every dynamic component, but not every component declares it
    if (!declared.has(inputName)) return;

    const value = values[inputName];
    if (value === undefined) return;
    if (!signalDriven.has(inputName) && this.ownInputs.has(inputName) && Object.is(value, this.originValues[inputName])) return;
    this.ownInputs.delete(inputName);
    this.originValues[inputName] = value;
    ref.setInput(inputName, value);
  });

  // output wiring: use `Object.keys(values)` instead of `Object.keys(incoming)`, otherwise unchanged
  const outputNames = new Set<string>([
    ...Object.keys(values).map((n) => `${n}Change`),
    ...Object.keys(dc.outputs ?? {}),
  ]);
    outputNames.forEach((outputName) => {
      const inputName = outputName.endsWith("Change")
        ? outputName.slice(0, -"Change".length)
        : undefined;
      /** instance property exposing the output: the output name itself (@Output()/output() field) */
      let outputRef = ref.instance[outputName];
      /**
       * Fallback for the implicit `<input>Change` output of a `model()` input: the model signal
       * itself (named like the input). Only a signal is accepted here, so input values that happen
       * to expose `subscribe` (e.g. an Observable) are not mistaken for outputs.
       */
      if (
        !(outputRef && typeof outputRef.subscribe === "function") &&
        inputName && isSignal(ref.instance[inputName])
      ) {
        outputRef = ref.instance[inputName];
      }
      if (outputRef && typeof outputRef.subscribe === "function") {
        this.subs.push(
          outputRef.subscribe((value: any) =>
            this.onOutputEmit(outputName, value)
          ),
        );
      }
    });
  }

  /**
   * Called when a wired output of the dynamic component emits.
   */
  private onOutputEmit(outputName: string, value: any) {
  const dc = this.dynamicComponent();
  if (!dc) return;

  // 1. host handler first, so nothing below can prevent it
  const handler = dc.outputs?.[outputName];
  if (isSignal(handler)) {
    (handler as WritableSignal<any>).set(value);
  } else if (typeof handler === 'function') {
    (handler as (value: any) => void)(value);
  }

  // 2. write back to the input definition
  const inputName = outputName.endsWith('Change') ? outputName.slice(0, -'Change'.length) : undefined;
  if (inputName && dc.inputs && inputName in dc.inputs) {
    const current = dc.inputs[inputName];
    if (isSignal(current) && 'set' in current) {
      (current as WritableSignal<any>).set(value); // keep the signal, don't replace it with the value
    } else {
      this.ownInputs.add(inputName);
      dc.inputs[inputName] = value;
    }
    this.componentRef?.setInput(inputName, value);
    this.dynamicComponentChange.emit(dc);
  }
}

  private unsubscribeOutputs() {
    this.subs.forEach((s) => s.unsubscribe());
    this.subs = [];
  }

  private destroyComponent() {
    this.unsubscribeOutputs();
    this.componentRef?.destroy();
    this.componentRef = undefined;
    this.lastComponent = undefined;
    this.ownInputs.clear();
    this.originValues = {};
  }
}
