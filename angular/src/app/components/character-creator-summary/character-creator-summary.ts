import { Component, inject, input, output } from '@angular/core';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';

import { LocaleService } from '@/locale/locale.service';
import { PortraitFilesService } from '../../shell/portrait-files.service';
import { CharacterBaseData } from '@/models/Character';

@Component({
  selector: 'app-character-creator-summary',
  imports: [MatFormFieldModule, MatInputModule],
  templateUrl: './character-creator-summary.html',
  styleUrl: './character-creator-summary.scss',
})
export class CharacterCreatorSummary {
  protected readonly locale = inject(LocaleService);
  private readonly portraits = inject(PortraitFilesService);

  baseData = input.required<CharacterBaseData>();
  dataUpdated = output<CharacterBaseData>();

  portraitLabel(): string {
    if (this.baseData().imgSrc) return this.locale.t({ key: 'portrait.change' });
    return this.locale.t({ key: 'portrait.choose' });
  }

  async choosePortrait(): Promise<void> {
    const src = await this.portraits.pickPortrait();
    if (src === null) return;
    this.dataUpdated.emit({ ...this.baseData(), imgSrc: src });
  }

  removePortrait(): void {
    this.dataUpdated.emit({ ...this.baseData(), imgSrc: '' });
  }

  updateCharacterName(name: string) {
    this.dataUpdated.emit({
      ...this.baseData(),
      name,
    });
  }
}
