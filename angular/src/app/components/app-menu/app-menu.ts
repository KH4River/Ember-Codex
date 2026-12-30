import { Component, ElementRef, inject, signal } from '@angular/core';
import { IsActiveMatchOptions, RouterLink, RouterLinkActive } from '@angular/router';

import { LocaleService } from '@/locale/locale.service';
import { DESTINATIONS, type DestinationId } from '@/navigation/destinations';

export const ROUTES: Record<DestinationId, { path: string; fragment?: string }> = {
  home: { path: '/' },
  characters: { path: '/characters' },
  newCharacter: { path: '/character/new' },
  library: { path: '/packs' },
  content: { path: '/creation' },
  dice: { path: '/dice' },
  backup: { path: '/characters', fragment: 'backup' },
  settings: { path: '/settings' },
};

/** The three dots at the end of a page's title row, and the places they open. */
@Component({
  selector: 'app-menu',
  imports: [RouterLink, RouterLinkActive],
  templateUrl: './app-menu.html',
  styleUrl: './app-menu.scss',
  host: {
    '(document:keydown.escape)': 'close()',
    '(document:click)': 'closeFromOutside($event)',
  },
})
export class AppMenu {
  protected readonly locale = inject(LocaleService);
  private readonly element = inject<ElementRef<HTMLElement>>(ElementRef);

  protected readonly destinations = DESTINATIONS;
  protected readonly routes = ROUTES;
  protected readonly isOpen = signal(false);
  protected readonly matching: IsActiveMatchOptions = {
    paths: 'exact',
    fragment: 'exact',
    queryParams: 'ignored',
    matrixParams: 'ignored',
  };

  toggle(): void {
    this.isOpen.update((open) => !open);
  }

  close(): void {
    this.isOpen.set(false);
  }

  closeFromOutside(event: Event): void {
    if (!this.element.nativeElement.contains(event.target as Node)) {
      this.close();
    }
  }
}
