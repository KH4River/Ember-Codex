import { Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';

import { LocaleService } from '@/locale/locale.service';
import { AppMenu } from '@/components/app-menu/app-menu';

@Component({
  selector: 'app-homepage',
  imports: [AppMenu, RouterLink, MatButtonModule],
  templateUrl: './homepage.html',
  styleUrl: './homepage.scss',
})
export class Homepage {
  protected readonly locale = inject(LocaleService);
}
