import { Routes } from '@angular/router';

import { Homepage } from './pages/homepage/homepage';
import { CharacterListPage } from './pages/character-list-page/character-list-page';
import { CharacterCreationPage } from './pages/character-creation-page/character-creation-page';
import { CharacterSheetPage } from './pages/character-sheet-page/character-sheet-page';
import { CharacterLevelUpPage } from './pages/character-level-up-page/character-level-up-page';
import { PacksPage } from './pages/packs-page/packs-page';
import { CreationPage } from './pages/creation-page/creation-page';
import { SettingsPage } from './pages/settings-page/settings-page';

export const routes: Routes = [
  {
    path: '',
    component: Homepage,
  },
  {
    path: 'characters',
    component: CharacterListPage,
  },
  {
    path: 'packs',
    component: PacksPage,
  },
  {
    path: 'creation',
    component: CreationPage,
  },
  {
    path: 'settings',
    component: SettingsPage,
  },
  {
    path: 'character/new',
    component: CharacterCreationPage,
  },
  {
    path: 'character/:uuid',
    component: CharacterCreationPage,
  },
  {
    path: 'characters/:uuid/sheet',
    component: CharacterSheetPage,
  },
  {
    path: 'characters/:uuid/level-up',
    component: CharacterLevelUpPage,
  },
];
