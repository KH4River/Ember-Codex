import {
  Component, DestroyRef, ElementRef, Injector, afterNextRender, computed, effect, inject, signal, untracked, viewChild,
} from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatProgressBarModule } from '@angular/material/progress-bar';

import type { PageBox } from '@/api/RulebookApi';
import { LocaleService } from '@/locale/locale.service';
import type { Box } from '@/pdf-import/types';
import { RulebookService } from '@/rulebook/rulebook.service';

import { ReviewService } from './review.service';

const ZOOM_STEP = 0.25;
const ZOOMS = { least: 0.5, most: 3 };
/** A drag shorter than this share of the page is a click. */
const LEAST_DRAG = 0.01;

/** The box just drawn and the text read from it. */
interface Reading { box: PageBox; page: number; text?: { paragraphs: string; lines: string } }

/** The PDF page beside the form, where boxes are drawn. */
@Component({
  selector: 'app-review-sheet',
  imports: [MatButtonModule, MatProgressBarModule],
  templateUrl: './review-sheet.html',
  styleUrl: './review-sheet.scss',
  host: { '(document:keydown.escape)': 'dismiss()', '(keydown)': 'onKey($event)' },
})
export class ReviewSheet {
  protected readonly locale = inject(LocaleService);
  protected readonly review = inject(ReviewService);
  private readonly api = inject(RulebookService).api!;
  private readonly injector = inject(Injector);
  private readonly scroll = viewChild.required<ElementRef<HTMLElement>>('scroll');
  private readonly popover = viewChild<ElementRef<HTMLElement>>('popover');
  private readonly ruleMark = viewChild<ElementRef<HTMLElement>>('ruleMark');
  protected readonly zooms = ZOOMS;

  protected readonly page = signal(1);
  protected readonly pages = signal(1);
  protected readonly zoom = signal(1);
  protected readonly image = signal<string | null>(null);
  protected readonly loading = signal(false);
  /** Where the PDF was, once it can no longer be found. */
  protected readonly missing = signal<string | null>(null);
  protected readonly otherBook = signal(false);
  protected readonly drag = signal<PageBox | null>(null);
  protected readonly reading = signal<Reading | null>(null);
  /** Where the rule asked about stands on this page. */
  protected readonly mark = signal<Box | null>(null);
  private start: { x: number; y: number } | null = null;

  protected readonly box = computed(() => this.drag() ?? this.reading()?.box ?? null);
  private readonly entryId = computed(() => this.review.selected()?.id);

  constructor() {
    // Only another entry moves the page: clearing a note stays where it is.
    effect(() => {
      if (this.entryId() !== undefined) {
        untracked(() => this.showEntry());
      }
    });
    inject(DestroyRef).onDestroy(() => void this.api.closePages());
  }

  go(page: number): void {
    const next = Math.max(1, Math.trunc(page) || 1);
    if (next === this.page() && this.image()) {
      return;
    }
    this.page.set(next);
    this.reading.set(null);
    this.mark.set(null);
    void this.load();
  }

  /** Turns to a rule and marks it, or only turns where its place is unknown. */
  show(page: number, box?: Box): void {
    this.go(page);
    this.mark.set(box ?? null);
    afterNextRender(() => this.reveal(), { injector: this.injector });
  }

  /** Also run once a turned page's picture has its height. */
  protected reveal(): void {
    this.ruleMark()?.nativeElement.scrollIntoView?.({ block: 'center' });
  }

  private showEntry(): void {
    const entry = this.review.selected()!;
    const note = entry.notes.find(({ box }) => box);
    this.show(note?.page ?? entry.page, note?.box);
  }

  focus(): void {
    this.scroll().nativeElement.focus();
  }

  private async load(): Promise<void> {
    const page = this.page();
    this.loading.set(true);
    const held = await this.api.page(page);
    if (page !== this.page()) {
      return;
    }
    this.loading.set(false);
    if ('missing' in held) {
      this.missing.set(held.missing);
      this.image.set(null);
      return;
    }
    this.missing.set(null);
    this.pages.set(held.pages);
    this.image.set(held.url);
  }

  protected step(by: number): void {
    this.go(Math.min(this.pages(), this.page() + by));
  }

  protected zoomBy(steps: number): void {
    this.zoom.update((zoom) => Math.min(ZOOMS.most, Math.max(ZOOMS.least, zoom + steps * ZOOM_STEP)));
  }

  protected async findPdf(): Promise<void> {
    this.otherBook.set(false);
    const found = await this.api.findPdf(this.locale.locale());
    if (found === 'other') {
      this.otherBook.set(true);
    } else if (found === 'found') {
      void this.load();
    }
  }

  protected onKey(event: KeyboardEvent): void {
    if ((event.target as Element).closest('input, .popover')) {
      return;
    }
    const keys: Record<string, () => void> = {
      PageUp: () => this.step(-1),
      PageDown: () => this.step(1),
      '+': () => this.zoomBy(1),
      '-': () => this.zoomBy(-1),
    };
    const act = keys[event.key];
    if (act) {
      event.preventDefault();
      act();
    }
  }

  protected press(event: PointerEvent): void {
    event.preventDefault();
    const sheet = event.currentTarget as HTMLElement;
    sheet.setPointerCapture(event.pointerId);
    this.start = share(event, sheet);
    this.reading.set(null);
  }

  protected pull(event: PointerEvent): void {
    if (!this.start) {
      return;
    }
    const at = share(event, event.currentTarget as HTMLElement);
    this.drag.set({
      x: Math.min(this.start.x, at.x),
      y: Math.min(this.start.y, at.y),
      width: Math.abs(at.x - this.start.x),
      height: Math.abs(at.y - this.start.y),
    });
  }

  protected async release(): Promise<void> {
    const box = this.drag();
    this.start = null;
    this.drag.set(null);
    if (!box || box.width < LEAST_DRAG || box.height < LEAST_DRAG) {
      return;
    }
    const drawn: Reading = { box, page: this.page() };
    this.reading.set(drawn);
    const text = await this.api.readBox(drawn.page, box);
    if (this.reading() === drawn) {
      this.reading.set({ ...drawn, text });
      // Enter then takes the first choice.
      afterNextRender(() => this.popover()?.nativeElement.querySelector('button')?.focus(), { injector: this.injector });
    }
  }

  dismiss(): void {
    const held = this.popover()?.nativeElement.contains(document.activeElement);
    this.start = null;
    this.drag.set(null);
    this.reading.set(null);
    if (held) {
      this.focus();
    }
  }

  protected into(append: boolean): void {
    this.review.target()!.write(this.reading()!.text!.paragraphs, append);
    this.dismiss();
  }

  protected async readEntry(): Promise<void> {
    const { page, text } = this.reading()!;
    this.dismiss();
    const read = await this.api.readEntry(this.review.state().kind, page, text!.lines);
    if (read) {
      this.review.store.take(read);
    }
  }
}

/** Where the pointer is, as a share of the page. */
function share(event: PointerEvent, sheet: HTMLElement): { x: number; y: number } {
  const bounds = sheet.getBoundingClientRect();
  const within = (value: number) => Math.min(1, Math.max(0, value));
  return {
    x: within((event.clientX - bounds.left) / bounds.width),
    y: within((event.clientY - bounds.top) / bounds.height),
  };
}
