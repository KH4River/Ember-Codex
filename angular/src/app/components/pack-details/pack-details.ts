import { Component, inject, input, output } from '@angular/core';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';

import type { PackDetails } from '@/models/Authoring';
import { LocaleService } from '@/locale/locale.service';

/** The boxes for the name and terms of a pack the player writes. */
@Component({
  selector: 'app-pack-details',
  imports: [MatFormFieldModule, MatInputModule],
  templateUrl: './pack-details.html',
  styleUrl: './pack-details.scss',
})
export class PackDetailsFields {
  protected readonly locale = inject(LocaleService);

  readonly details = input.required<PackDetails>();
  readonly changed = output<Partial<PackDetails>>();

  protected valueOf(event: Event): string {
    return (event.target as HTMLInputElement).value;
  }
}
