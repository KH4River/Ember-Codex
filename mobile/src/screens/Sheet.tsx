import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import {
  AppState,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type ScrollViewInstance,
} from 'react-native';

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
import { asksFirst, type SpellCast } from '../../../shared/characters/sheetSpells';
import { SpellsView } from '../sheet/SpellsView';
import { textInfo, type SheetInfo } from '../../../shared/characters/sheetInfo';
import { createSheetStore, type SheetStore } from '../../../shared/characters/sheetStore';
import { PinnedBlock } from '../sheet/PinnedBlock';
import { StatusRow } from '../sheet/StatusRow';
import { StatusSheet } from '../sheet/StatusSheet';
import { ViewTabs, type ViewName } from '../sheet/ViewTabs';
import { useAppearance } from '../ui/appearance';
import { FeaturesView } from '../sheet/FeaturesView';
import { InventoryView } from '../sheet/InventoryView';
import { OverviewView } from '../sheet/OverviewView';
import { RestSheet } from '../sheet/RestSheet';
import { CoinSheet } from '../sheet/CoinSheet';
import type { RollPreferences } from '../../../shared/models/Advantage';
import { BottomStrip, type Tile } from '../ui/BottomStrip';
import { LoadingBar } from '../ui/LoadingBar';
import { BottomSheet } from '../ui/Sheet';
import { useReducedMotion } from '../ui/useReducedMotion';

export function Sheet({ uuid, go }: { uuid: string; go: (place: Place) => void }) {
  const { store, flow, sheet, failure, defaults } = useSheet(uuid);
  if (sheet === null) {
    return (
      <>
        <View style={styles.screen}>
          {failure === null && <LoadingBar />}
          {failure !== null && <Notice message="mobile.sheetLoadFailed" retry={store.load} />}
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
      sheet={sheet}
      defaults={defaults}
      failed={failure !== null}
    />
  );
}

/** The store of the open sheet, written out when the sheet is left or the app
 *  goes to the background. */
function useSheet(uuid: string) {
  const [store] = useState(() => createSheetStore(database.api, uuid));
  const state = useSyncExternalStore(store.subscribe, store.state);
  const { translate, render } = useAppearance();
  const [flow] = useState(() =>
    rollFlow(store, { t: translate, render, now: Date.now, random: Math.random })
  );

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

  return { store, flow, ...state };
}

type Prompt =
  | 'hp'
  | 'status'
  | 'coins'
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
  sheet,
  defaults,
  failed,
}: {
  uuid: string;
  go: (place: Place) => void;
  store: SheetStore;
  flow: RollFlow;
  sheet: SheetData;
  defaults: RollPreferences;
  failed: boolean;
}) {
  const [open, setOpen] = useState<ViewName>('actions');
  const [width, setWidth] = useState(0);
  const pager = useRef<ScrollViewInstance>(null);
  const reduced = useReducedMotion();
  const [prompt, setPrompt] = useState<Prompt>(null);
  const close = () => setPrompt(null);
  const rolling = useSyncExternalStore(flow.subscribe, flow.pending);
  let dismiss = close;
  if (rolling !== null) {
    dismiss = flow.cancel;
  }
  const views: ViewName[] = ['actions'];
  if (sheet.spells.length > 0) {
    views.push('spells');
  }
  views.push('features', 'overview', 'inventory');
  const { t } = useAppearance();
  const tiles: Tile[] = [];
  // At 0 hit points there is no resting.
  if (canAct(sheet)) {
    tiles.push(
      { label: t('sheet.shortRest'), icon: 'bedtime', run: () => setPrompt({ rest: 'short' }) },
      { label: t('sheet.longRest'), icon: 'hotel', run: () => setPrompt({ rest: 'long' }) }
    );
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
    if (asksFirst(cast)) {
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
        {failed && <Notice message="error.saveSheet" retry={store.flush} />}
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
                <FeaturesView sheet={sheet} store={store} showInfo={setPrompt} />
              )}
              {view === 'overview' && (
                <OverviewView sheet={sheet} store={store} flow={flow} defaults={defaults} />
              )}
              {view === 'inventory' && (
                <InventoryView
                  sheet={sheet}
                  store={store}
                  showInfo={setPrompt}
                  openCoins={() => setPrompt('coins')}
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
        {rolling !== null && <PromptSheet prompt={rolling} cancel={flow.cancel} />}
        {rolling === null && prompt === 'hp' && <HpSheet store={store} flow={flow} close={close} />}
        {rolling === null && prompt === 'status' && <StatusSheet sheet={sheet} store={store} />}
        {rolling === null && prompt === 'coins' && (
          <CoinSheet sheet={sheet} store={store} close={close} />
        )}
        {rolling === null && typeof prompt === 'object' && prompt !== null && 'rest' in prompt && (
          <RestSheet rest={prompt.rest} sheet={sheet} flow={flow} close={close} />
        )}
        {rolling === null && typeof prompt === 'object' && prompt !== null && 'name' in prompt && (
          <TextSheet info={prompt} close={close} />
        )}
        {rolling === null && typeof prompt === 'object' && prompt !== null && 'cast' in prompt && (
          <CastSheet cast={prompt.cast} level={prompt.level} flow={flow} close={close} />
        )}
        {rolling === null &&
          typeof prompt === 'object' &&
          prompt !== null &&
          'damage' in prompt && (
            <DamageSheet action={prompt.damage} steps={prompt.steps} flow={flow} close={close} />
          )}
      </BottomSheet>
    </>
  );
}

function Notice({
  message,
  retry,
}: {
  message: 'mobile.sheetLoadFailed' | 'error.saveSheet';
  retry: () => void;
}) {
  const { palette, t } = useAppearance();
  return (
    <View
      accessibilityRole="alert"
      style={[styles.notice, { backgroundColor: palette.errorContainer }]}
    >
      <Text style={[styles.failure, { color: palette.onErrorContainer }]}>{t(message)}</Text>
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
});
