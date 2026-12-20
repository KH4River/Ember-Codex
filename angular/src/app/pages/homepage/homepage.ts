import { Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';

import { LocaleService } from '@/locale/locale.service';
import { DESTINATIONS } from '@/navigation/destinations';

const PLACES = [
  { id: 'library', path: '/packs', fragment: undefined },
  { id: 'backup', path: '/characters', fragment: 'backup' },
  { id: 'settings', path: '/settings', fragment: undefined },
] as const;

@Component({
  selector: 'app-homepage',
  imports: [RouterLink],
  templateUrl: './homepage.html',
  styleUrl: './homepage.scss',
})
export class Homepage {
  protected readonly locale = inject(LocaleService);
  protected readonly places = PLACES.map((place) => ({
    ...place,
    ...DESTINATIONS.find(({ id }) => id === place.id)!,
  }));
}
