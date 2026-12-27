import { Routes } from '@angular/router';

import { Homepage } from './pages/homepage/homepage';
import { CharacterListPage } from './pages/character-list-page/character-list-page';
import { CharacterSheetPage } from './pages/character-sheet-page/character-sheet-page';

// The screens opened now and then load when asked for.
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
    loadComponent: () => import('./pages/packs-page/packs-page').then((page) => page.PacksPage),
  },
  {
    path: 'packs/review',
    loadComponent: () => import('./pages/review-page/review-page').then((page) => page.ReviewPage),
  },
  {
    path: 'creation',
    loadComponent: () => import('./pages/creation-page/creation-page').then((page) => page.CreationPage),
  },
  {
    path: 'settings',
    loadComponent: () => import('./pages/settings-page/settings-page').then((page) => page.SettingsPage),
  },
  {
    path: 'character/new',
    loadComponent: () => import('./pages/character-creation-page/character-creation-page').then((page) => page.CharacterCreationPage),
  },
  {
    path: 'character/:uuid',
    loadComponent: () => import('./pages/character-creation-page/character-creation-page').then((page) => page.CharacterCreationPage),
  },
  {
    path: 'characters/:uuid/sheet',
    component: CharacterSheetPage,
  },
  {
    path: 'characters/:uuid/prepared',
    loadComponent: () => import('./pages/character-prepared-page/character-prepared-page').then((page) => page.CharacterPreparedPage),
  },
  {
    path: 'characters/:uuid/level-up',
    loadComponent: () => import('./pages/character-level-up-page/character-level-up-page').then((page) => page.CharacterLevelUpPage),
  },
];
