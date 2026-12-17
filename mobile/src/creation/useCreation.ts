import { useEffect, useState, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';

import {
  createCreationStore,
  type CreationApi,
  type CreationState,
  type CreationStore,
} from '../../../shared/characters/creationStore';
import type { Locale } from '../../../shared/i18n/messages';
import { database } from '../data/opSqlite';
import { draftStorage } from '../platform/draftStorage';
import { useAppearance } from '../ui/appearance';

export interface StepProps {
  store: CreationStore;
  state: CreationState;
}

function databaseApi(locale: Locale): CreationApi {
  return {
    load: (uuid) => database.api.loadCharacter(uuid),
    save: (character) => database.api.saveCharacter(character, locale),
    listOrigins: () => database.api.listOrigins(),
    listClasses: () => database.api.listClasses(),
    listCreationContent: () => database.api.listCreationContent(),
    listPremades: () => database.api.listPremades(),
    listClassOptions: (ref) => database.api.listClassOptions(ref),
    getSpeciesDetail: (ref) => database.api.getSpeciesDetail(ref),
  };
}

/** The store of one character, its draft written out when the screen is left or
 *  the app goes to the background. */
export function useCreation(uuid: string | null): StepProps {
  const { translate, locale } = useAppearance();
  const [store] = useState(() =>
    createCreationStore(databaseApi(locale), draftStorage, uuid, translate)
  );
  const state = useSyncExternalStore(store.subscribe, store.state);

  useEffect(() => {
    store.load();
    const listener = AppState.addEventListener('change', (next) => {
      if (next !== 'active') {
        store.flush();
      }
    });
    return () => {
      listener.remove();
      store.flush();
    };
  }, [store]);

  return { store, state };
}
