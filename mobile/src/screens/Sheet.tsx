import { useEffect, useState, useSyncExternalStore, type ReactNode } from 'react';
import {
  Alert,
  AppState,
  BackHandler,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { restChangeMoments, type RestMoment } from '../../../shared/characters/choiceChange';
import { canAct } from '../../../shared/characters/sheetHp';
import { spellStep } from '../../../shared/characters/sheetPlay';
import { canLevelUp } from '../../../shared/characters/sheetProfile';
import type { ActionDetail, ActionStep, SheetData } from '../../../shared/models/Sheet';
import { database } from '../data/opSqlite';
import { ActionsView } from '../sheet/ActionsView';
import { DamageSheet } from '../sheet/DamageSheet';
import { TextSheet } from '../sheet/TextSheet';
import type { Place } from '../navigation/stack';
import { HpSheet } from '../sheet/HpSheet';
import { PromptSheet } from '../sheet/PromptSheet';
import { rollFlow, type RollFlow } from '../../../shared/characters/rollFlow';
import { CastSheet } from '../sheet/CastSheet';
import { asksBeforeCast, type SpellCast } from '../../../shared/characters/sheetSpells';
import { SpellsView } from '../sheet/SpellsView';
import { textInfo, type SheetInfo } from '../../../shared/characters/sheetInfo';
import {
  createSheetStore,
  failureText,
  type SheetFailure,
  type SheetStore,
} from '../../../shared/characters/sheetStore';
import {
  openSection,
  sectionPage,
  sheetSections,
  shortcutsFor,
  turnPage,
  type PageIndex,
} from '../../../shared/characters/sheetSections';
import { sectionTiles } from '../../../shared/characters/sheetTiles';
import type { MessageKey } from '../../../shared/i18n/en';
import { PinnedBlock } from '../sheet/PinnedBlock';
import { StatusRow } from '../sheet/StatusRow';
import { StatusSheet } from '../sheet/StatusSheet';
import { SectionsPage } from '../sheet/SectionsPage';
import { SwipePages } from '../sheet/SwipePages';
import { ShortcutBar } from '../sheet/ViewTabs';
import { useAppearance } from '../ui/appearance';
import { FeaturesView } from '../sheet/FeaturesView';
import { InventoryView } from '../sheet/InventoryView';
import { AbilitiesView } from '../sheet/AbilitiesView';
import { CharacterView } from '../sheet/CharacterView';
import { RestSheet } from '../sheet/RestSheet';
import { CoinSheet } from '../sheet/CoinSheet';
import { ExperienceSheet } from '../sheet/ExperienceSheet';
import type { SheetSection, SheetShortcuts } from '../../../shared/models/SheetSection';
import { BottomStrip, type Tile } from '../ui/BottomStrip';
import { Button } from '../ui/Button';
import { LoadingBar } from '../ui/LoadingBar';
import { BottomSheet } from '../ui/Sheet';

export function Sheet({ uuid, go }: { uuid: string; go: (place: Place) => void }) {
  const { store, flow, release, sheet, failure } = useSheet(uuid);
  if (sheet === null) {
    return (
      <>
        <View style={styles.screen}>
          {failure === null && <LoadingBar />}
          {failure !== null && <Notice failure={failure} uuid={uuid} retry={store.load} />}
        </View>
        <BottomStrip current={{ name: 'sheet', uuid }} go={go} />
      </>
    );
  }
  return (
    <Loaded
      uuid={uuid}
      go={go}
      store={store}
      flow={flow}
      release={release}
      sheet={sheet}
      failure={failure}
    />
  );
}

/** The store of the open sheet, written out when the sheet is left or the app
 *  goes to the background. */
export function useSheet(uuid: string) {
  const [store] = useState(() => createSheetStore(database.api, uuid));
  const state = useSyncExternalStore(store.subscribe, store.state);
  const { translate, render } = useAppearance();
  const [held] = useState(heldWrite);
  const [flow] = useState(() =>
    rollFlow(store, { t: translate, render, now: Date.now, random: Math.random }, held.hold)
  );

  const [leave] = useState(() => async () => {
    const lost = await store.close(translate);
    if (lost !== null) Alert.alert(lost);
  });

  useEffect(() => {
    store.load();
    const listener = AppState.addEventListener('change', (next) => {
      if (next !== 'active') {
        held.release();
        store.flush();
      }
    });
    return () => {
      listener.remove();
      held.release();
      leave();
    };
  }, [store, held, leave]);

  return { store, flow, release: held.release, ...state };
}

/** A death save's write, kept until its dice settle or the sheet is left. */
function heldWrite() {
  let write: (() => void) | null = null;
  return {
    hold(next: () => void) {
      write = next;
    },
    release() {
      const due = write;
      write = null;
      due?.();
    },
  };
}

type Prompt =
  | 'hp'
  | 'status'
  | 'coins'
  | 'experience'
  | { rest: 'short' | 'long' }
  | SheetInfo
  | { cast: SpellCast; level: number }
  | { damage: ActionDetail; steps: ActionStep[] }
  | null;

function Loaded({
  uuid,
  go,
  store,
  flow,
  release,
  sheet,
  failure,
}: {
  uuid: string;
  go: (place: Place) => void;
  store: SheetStore;
  flow: RollFlow;
  release: () => void;
  sheet: SheetData;
  failure: SheetFailure | null;
}) {
  const { page, third, turn, open, showSections } = usePages();
  const shortcuts = shortcutsFor(sheet);
  let marked: SheetSection | 'sections' = 'sections';
  if (page !== 2) {
    marked = shortcuts[page];
  }
  const [prompt, setPrompt] = useState<Prompt>(null);
  const close = () => setPrompt(null);
  const [rested, setRested] = useState<RestMoment | null>(null);
  const rolling = useSyncExternalStore(flow.subscribe, flow.pending);
  let dismiss = close;
  if (rolling !== null) {
    dismiss = flow.cancel;
  }
  const { t, translate } = useAppearance();
  const tiles: Tile[] = [];
  const openSettings = () => go({ name: 'characterSettings', uuid });
  // At 0 hit points there is no resting.
  if (canAct(sheet)) {
    tiles.push(
      { label: t('sheet.shortRest'), icon: 'bedtime', run: () => setPrompt({ rest: 'short' }) },
      { label: t('sheet.longRest'), icon: 'hotel', run: () => setPrompt({ rest: 'long' }) }
    );
  }
  const changes = restChangeMoments(sheet);
  if (changes.length > 0) {
    tiles.push({
      label: t('restChange.title'),
      icon: 'auto_stories',
      run: () => go({ name: 'restChange', uuid }),
    });
  }
  tiles.push({ label: t('sheet.edit'), icon: 'edit', run: () => go({ name: 'edit', uuid }) });
  if (canLevelUp(sheet)) {
    tiles.push({
      label: t('sheet.levelUp'),
      icon: 'upgrade',
      run: () => go({ name: 'levelUp', uuid }),
    });
  }
  tiles.push({ label: t('mobile.characterSettings'), icon: 'tune', run: openSettings });
  const own = { title: t('mobile.thisCharacter'), tiles };

  function showText(name: string, body: string | null) {
    setPrompt(textInfo(name, body));
  }

  /** A spell with nothing to choose is cast at once. */
  function openCast(cast: SpellCast, level: number) {
    if (asksBeforeCast(cast)) {
      setPrompt({ cast, level });
      return;
    }
    const play = spellStep(cast.action, cast.spell.level, level, null);
    if (play !== null) flow.start(play);
  }

  function openDamage(action: ActionDetail, steps: ActionStep[]) {
    setPrompt({ damage: action, steps });
  }

  const sections: Record<SheetSection, ReactNode> = {
    actions: (
      <ActionsView
        sheet={sheet}
        store={store}
        flow={flow}
        showText={showText}
        openCast={openCast}
        openDamage={openDamage}
      />
    ),
    spells: (
      <SpellsView
        uuid={uuid}
        sheet={sheet}
        store={store}
        flow={flow}
        showInfo={setPrompt}
        openCast={openCast}
      />
    ),
    abilities: <AbilitiesView sheet={sheet} flow={flow} />,
    features: <FeaturesView sheet={sheet} store={store} showInfo={setPrompt} rollTool={flow.toolCheck} />,
    inventory: (
      <InventoryView
        sheet={sheet}
        store={store}
        showInfo={setPrompt}
        openCoins={() => setPrompt('coins')}
      />
    ),
    character: (
      <CharacterView
        sheet={sheet}
        store={store}
        openExperience={() => setPrompt('experience')}
      />
    ),
  };
  const views = sheetSections(sheet).map((section) => ({
    key: section as string,
    page: sectionPage(shortcuts, section, third),
    node: sections[section],
  }));
  views.push({
    key: 'tiles',
    page: sectionPage(shortcuts, null, third),
    node: (
      <SectionsPage
        tiles={sectionTiles(sheet, translate)}
        open={(section) => open(shortcuts, section)}
        editShortcuts={openSettings}
      />
    ),
  });

  return (
    <>
      <View style={styles.screen}>
        <PinnedBlock sheet={sheet} store={store} flow={flow} openHp={() => setPrompt('hp')} />
        <StatusRow sheet={sheet} open={() => setPrompt('status')} />
        {failure !== null && <Notice failure={failure} uuid={uuid} retry={store.flush} />}
        {rested !== null && (
          <Rested
            rest={rested}
            changes={changes.includes(rested)}
            open={() => go({ name: 'restChange', uuid, rest: rested })}
            dismiss={() => setRested(null)}
          />
        )}
        <SwipePages current={page} turn={turn} views={views} />
      </View>
      <BottomStrip current={{ name: 'sheet', uuid }} go={go} own={own}>
        <ShortcutBar
          shortcuts={shortcuts}
          marked={marked}
          choose={(section) => open(shortcuts, section)}
          showSections={showSections}
        />
      </BottomStrip>
      <BottomSheet visible={prompt !== null || rolling !== null} onClose={dismiss}>
        {rolling !== null && (
          <PromptSheet prompt={rolling} cancel={flow.cancel} settled={release} />
        )}
        {rolling === null && prompt === 'hp' && <HpSheet store={store} flow={flow} close={close} />}
        {rolling === null && prompt === 'status' && <StatusSheet sheet={sheet} store={store} />}
        {rolling === null && prompt === 'coins' && (
          <CoinSheet sheet={sheet} store={store} close={close} />
        )}
        {rolling === null && prompt === 'experience' && (
          <ExperienceSheet store={store} close={close} />
        )}
        {rolling === null && typeof prompt === 'object' && prompt !== null && 'rest' in prompt && (
          <RestSheet
            rest={prompt.rest}
            sheet={sheet}
            store={store}
            flow={flow}
            close={close}
            done={setRested}
          />
        )}
        {rolling === null && typeof prompt === 'object' && prompt !== null && 'name' in prompt && (
          <TextSheet info={prompt} close={close} />
        )}
        {rolling === null && typeof prompt === 'object' && prompt !== null && 'cast' in prompt && (
          <CastSheet
            sheet={sheet}
            cast={prompt.cast}
            level={prompt.level}
            flow={flow}
            close={close}
          />
        )}
        {rolling === null &&
          typeof prompt === 'object' &&
          prompt !== null &&
          'damage' in prompt && (
            <DamageSheet
              sheet={sheet}
              action={prompt.damage}
              steps={prompt.steps}
              flow={flow}
              close={close}
            />
          )}
      </BottomSheet>
    </>
  );
}

/** Which of the three pages is up, and what the third one holds. */
function usePages() {
  const [page, setPage] = useState<PageIndex>(0);
  const [third, setThird] = useState<SheetSection | null>(null);
  const [last, setLast] = useState<PageIndex>(0);

  function show(next: PageIndex) {
    if (next !== 2) {
      setLast(next);
    }
    setPage(next);
  }

  // Back leaves the third page before it leaves the sheet.
  useEffect(() => {
    if (page !== 2) return;
    const listener = BackHandler.addEventListener('hardwareBackPress', () => {
      setPage(last);
      return true;
    });
    return () => listener.remove();
  }, [page, last]);

  return {
    page,
    third,
    turn(step: -1 | 1) {
      show(turnPage(page, step));
    },
    open(shortcuts: SheetShortcuts, section: SheetSection) {
      const at = openSection(shortcuts, section, third);
      setThird(at.third);
      show(at.page);
    },
    showSections() {
      setThird(null);
      show(2);
    },
  };
}

const RESTED: Record<RestMoment, MessageKey> = {
  short_rest: 'sheet.rest.shortDone',
  long_rest: 'sheet.rest.longDone',
};

/** Says a rest was taken, until tapped, and opens what it lets change. */
function Rested({
  rest,
  changes,
  open,
  dismiss,
}: {
  rest: RestMoment;
  changes: boolean;
  open: () => void;
  dismiss: () => void;
}) {
  const { palette, t } = useAppearance();
  return (
    <View style={[styles.rested, { backgroundColor: palette.selected }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLiveRegion="polite"
        style={styles.restedWords}
        onPress={dismiss}
      >
        <Text style={{ color: palette.onSelected }}>{t(RESTED[rest])}</Text>
      </Pressable>
      {changes && <Button tone="outlined" text={t('restChange.title')} onPress={open} />}
    </View>
  );
}

export function Notice({
  failure,
  uuid,
  retry,
}: {
  failure: SheetFailure;
  uuid: string;
  retry: () => void;
}) {
  const { palette, t, translate } = useAppearance();
  return (
    <View
      accessibilityRole="alert"
      style={[styles.notice, { backgroundColor: palette.errorContainer }]}
    >
      <Text style={[styles.failure, { color: palette.onErrorContainer }]}>
        {failureText(failure, uuid, translate)}
      </Text>
      <Pressable accessibilityRole="button" style={styles.retry} onPress={retry}>
        <Text style={[styles.again, { color: palette.onErrorContainer }]}>
          {t('mobile.tryAgain')}
        </Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  notice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginHorizontal: 16,
    marginVertical: 8,
    paddingLeft: 16,
    borderRadius: 8,
  },
  failure: { flex: 1 },
  retry: { minHeight: 48, justifyContent: 'center', paddingHorizontal: 16 },
  again: { fontWeight: '500' },
  restedWords: { flexGrow: 1, minHeight: 48, justifyContent: 'center' },
  rested: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: 12,
    paddingVertical: 8,
    marginHorizontal: 16,
    marginVertical: 8,
    paddingHorizontal: 16,
    borderRadius: 8,
  },
});
