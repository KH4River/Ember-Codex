import { Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';

import { ROUTES } from '@/components/app-menu/app-menu';
import { LocaleService } from '@/locale/locale.service';
import { HOME_DOORS, HOME_PLACES } from '@/navigation/destinations';

@Component({
  selector: 'app-homepage',
  imports: [RouterLink],
  templateUrl: './homepage.html',
  styleUrl: './homepage.scss',
})
export class Homepage {
  protected readonly locale = inject(LocaleService);
  protected readonly doors = HOME_DOORS;
  protected readonly places = HOME_PLACES;
  protected readonly routes = ROUTES;
}
