import { Component, computed, inject, input, model } from '@angular/core';

import { LocaleService } from '@/locale/locale.service';

const SIDES = {
  start: { key: '[', hide: 'chevron_left', show: 'chevron_right' },
  end: { key: ']', hide: 'chevron_right', show: 'chevron_left' },
} as const;

/** A column beside a form that folds to a slim strip: the arrow stays in its
 *  header, and `[` or `]` does the same from the keyboard. */
@Component({
  selector: 'app-side-panel',
  templateUrl: './side-panel.html',
  styleUrl: './side-panel.scss',
  host: {
    '[class.folded]': '!open()',
    '(document:keydown)': 'onKey($event)',
  },
})
export class SidePanel {
  protected readonly locale = inject(LocaleService);

  readonly side = input.required<keyof typeof SIDES>();
  readonly heading = input.required<string>();
  readonly open = model(true);

  protected readonly arrow = computed(() => {
    const arrows = SIDES[this.side()];
    if (this.open()) {
      return arrows.hide;
    }
    return arrows.show;
  });

  protected readonly toggleLabel = computed(() => {
    let key: 'panel.show' | 'panel.hide' = 'panel.show';
    if (this.open()) {
      key = 'panel.hide';
    }
    return this.locale.t({ key, values: { name: this.heading() } });
  });

  toggle(): void {
    this.open.update((open) => !open);
  }

  onKey(event: KeyboardEvent): void {
    const typing = (event.target as Element).closest('input, textarea, mat-select, [role="dialog"]');
    const modified = event.ctrlKey || event.altKey || event.metaKey;
    if (!typing && !modified && event.key === SIDES[this.side()].key) {
      this.toggle();
    }
  }
}
