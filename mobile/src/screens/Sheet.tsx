import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import {
  Alert,
  AppState,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type ScrollViewInstance,
} from 'react-native';

import { deriveSheet } from '../../../shared/characters/derive';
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
import { canCast } from '../../../shared/characters/sheetViews';
import type { MessageKey } from '../../../shared/i18n/en';
import { PinnedBlock } from '../sheet/PinnedBlock';
import { StatusRow } from '../sheet/StatusRow';
import { StatusSheet } from '../sheet/StatusSheet';
import { ViewTabs, type ViewName } from '../sheet/ViewTabs';
import { useAppearance } from '../ui/appearance';
import { FeaturesView } from '../sheet/FeaturesView';
import { InventoryView } from '../sheet/InventoryView';
import { AbilitiesView } from '../sheet/AbilitiesView';
import { CharacterView } from '../sheet/CharacterView';
import { RestSheet } from '../sheet/RestSheet';
import { CoinSheet } from '../sheet/CoinSheet';
import { ExperienceSheet } from '../sheet/ExperienceSheet';
import type { RollPreferences } from '../../../shared/models/Advantage';
import { BottomStrip, type Tile } from '../ui/BottomStrip';
import { Button } from '../ui/Button';
import { LoadingBar } from '../ui/LoadingBar';
import { BottomSheet } from '../ui/Sheet';
import { useReducedMotion } from '../ui/useReducedMotion';

export function Sheet({ uuid, go }: { uuid: string; go: (place: Place) => void }) {
  const { store, flow, release, sheet, failure, defaults } = useSheet(uuid);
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
      defaults={defaults}
      failure={failure}
    />
  );
}

/** The store of the open sheet, written out when the sheet is left or the app
 *  goes to the background. */
function useSheet(uuid: string) {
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
  defaults,
  failure,
}: {
  uuid: string;
  go: (place: Place) => void;
  store: SheetStore;
  flow: RollFlow;
  release: () => void;
  sheet: SheetData;
  defaults: RollPreferences;
  failure: SheetFailure | null;
}) {
  const [open, setOpen] = useState<ViewName>('actions');
  const [width, setWidth] = useState(0);
  const pager = useRef<ScrollViewInstance>(null);
  const reduced = useReducedMotion();
  const [prompt, setPrompt] = useState<Prompt>(null);
  const close = () => setPrompt(null);
  const [rested, setRested] = useState<RestMoment | null>(null);
  const rolling = useSyncExternalStore(flow.subscribe, flow.pending);
  let dismiss = close;
  if (rolling !== null) {
    dismiss = flow.cancel;
  }
  const views: ViewName[] = ['actions'];
  if (canCast(sheet, deriveSheet(sheet))) {
    views.push('spells');
  }
  views.push('abilities', 'features', 'inventory', 'character');
  const { t } = useAppearance();
  const tiles: Tile[] = [];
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
  const own = { title: t('mobile.thisCharacter'), tiles };

  function choose(view: ViewName) {
    setOpen(view);
    pager.current?.scrollTo({
      x: views.indexOf(view) * width,
      animated: !reduced,
    });
  }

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

  function swiped(x: number) {
    setOpen(views[Math.round(x / width)] ?? 'actions');
  }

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
        <ScrollView
          ref={pager}
          horizontal
          pagingEnabled
          showsHorizontalScrollIndicator={false}
          style={styles.screen}
          onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
          onMomentumScrollEnd={(event) => swiped(event.nativeEvent.contentOffset.x)}
        >
          {views.map((view) => (
            <ScrollView key={view} style={{ width }}>
              {view === 'actions' && (
                <ActionsView
                  sheet={sheet}
                  store={store}
                  flow={flow}
                  showText={showText}
                  openCast={openCast}
                  openDamage={openDamage}
                />
              )}
              {view === 'spells' && (
                <SpellsView
                  uuid={uuid}
                  sheet={sheet}
                  store={store}
                  flow={flow}
                  showInfo={setPrompt}
                  openCast={openCast}
                />
              )}
              {view === 'features' && (
                <FeaturesView
                  sheet={sheet}
                  store={store}
                  showInfo={setPrompt}
                  rollTool={flow.toolCheck}
                />
              )}
              {view === 'abilities' && <AbilitiesView sheet={sheet} flow={flow} />}
              {view === 'inventory' && (
                <InventoryView
                  sheet={sheet}
                  store={store}
                  showInfo={setPrompt}
                  openCoins={() => setPrompt('coins')}
                />
              )}
              {view === 'character' && (
                <CharacterView
                  sheet={sheet}
                  store={store}
                  defaults={defaults}
                  openExperience={() => setPrompt('experience')}
                />
              )}
            </ScrollView>
          ))}
        </ScrollView>
      </View>
      <BottomStrip current={{ name: 'sheet', uuid }} go={go} own={own}>
        <ViewTabs views={views} open={open} choose={choose} />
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

function Notice({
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
