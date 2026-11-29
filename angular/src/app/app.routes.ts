import { Routes } from '@angular/router';

import { Homepage } from './pages/homepage/homepage';
import { CharacterListPage } from './pages/character-list-page/character-list-page';
import { CharacterCreationPage } from './pages/character-creation-page/character-creation-page';
import { CharacterSheetPage } from './pages/character-sheet-page/character-sheet-page';
import { PacksPage } from './pages/packs-page/packs-page';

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
];
