import { Component, afterNextRender, inject } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { MatIconRegistry } from '@angular/material/icon';

import { BootScreen } from './boot/boot-screen';
import { BootService } from './boot/boot.service';
import { Navbar } from './components/navbar/navbar';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, Navbar, BootScreen],
  templateUrl: './app.html',
  styleUrl: './app.scss',
})
export class App {
  private _matIconRegistry = inject(MatIconRegistry);
  protected readonly boot = inject(BootService);

  constructor() {
    // The boot screen paints first; only then may the first-launch seed start.
    // `afterNextRender` is the one hook that runs after that paint.
    afterNextRender(() => {
      console.info('boot: loading-visible');
      void this.boot.start();
    });
  }

  ngOnInit() {
    this._matIconRegistry.setDefaultFontSetClass('material-symbols-outlined');
  }
}
