import { Component, inject } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatProgressBarModule } from '@angular/material/progress-bar';

import { LocaleService } from '@/locale/locale.service';
import { BootService } from './boot.service';

/**
 * What the window shows until the database is ready. It reads only the boot
 * service, so it never keeps the data layer on the critical path.
 */
@Component({
  selector: 'app-boot-screen',
  imports: [MatButtonModule, MatProgressBarModule],
  templateUrl: './boot-screen.html',
  styleUrl: './boot-screen.scss',
})
export class BootScreen {
  protected readonly boot = inject(BootService);
  protected readonly locale = inject(LocaleService);
}
