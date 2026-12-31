import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';

import type { ReviewDraft } from '@/packs/review';
import { RulebookService } from '@/rulebook/rulebook.service';

import { ReviewPage } from './review-page';
import { ReviewService } from './review.service';

const draft: ReviewDraft = {
  name: 'Lamps',
  source: { key: 'lamps', name: 'Lamps', version: '1', license: null, attribution: null },
  entries: [{
    id: 'spells:0', kind: 'spells', page: 3, status: 'check',
    entry: { key: 'ember', name: 'Ember', spellRange: 'Se1f' },
    notes: [{ kind: 'readers-differ', field: 'spellRange', detail: '"Self"' }],
  }],
};

describe('ReviewPage', () => {
  const api = {
    draft: vi.fn(async () => structuredClone(draft)),
    saveDraft: vi.fn(async () => undefined),
    page: vi.fn(async () => ({ url: 'data:image/png;base64,', pages: 9 })),
    closePages: vi.fn(async () => undefined),
    clear: vi.fn(async () => undefined),
    state: vi.fn(async () => ({ status: 'idle' })),
    onChange: vi.fn(),
  };
  let fixture: ComponentFixture<ReviewPage>;
  let element: HTMLElement;

  const settle = async () => {
    await fixture.whenStable();
    fixture.detectChanges();
  };
  const press = async (text: string) => {
    [...element.querySelectorAll('button')].find((button) => button.textContent!.trim() === text)!.click();
    await settle();
  };

  beforeEach(async () => {
    Object.assign(window, { electronAPI: { rulebook: api } });
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    fixture = TestBed.createComponent(ReviewPage);
    element = fixture.nativeElement as HTMLElement;
    fixture.detectChanges();
    await settle();
    await settle();
  });

  afterEach(() => {
    delete (window as { electronAPI?: unknown }).electronAPI;
  });

  it('shows the doubted entry and its page, and takes the other reading', async () => {
    expect(element.querySelector('h2.side-title, .entry-head h2')).not.toBeNull();
    expect(element.querySelector('.entry-head h2')!.textContent).toContain('Ember');
    expect(api.page).toHaveBeenCalledWith(3);

    await press('Use "Self"');

    expect(api.saveDraft).toHaveBeenCalled();
    expect(element.querySelector('.title p')!.textContent).toContain('All checked');
  });

  it('highlights the doubted rule on its page, on opening the entry and on a press', async () => {
    const review = fixture.debugElement.injector.get(ReviewService);
    const box = { x: 0.1, y: 0.2, width: 0.3, height: 0.05 };
    review.store.open({ ...structuredClone(draft), entries: [{
      id: 'species:0', kind: 'species', page: 3, status: 'check', entry: { key: 'ash', name: 'Ash' },
      notes: [{ kind: 'unmapped-mechanic', field: 'features', detail: 'Glow: You glow.', page: 4, box }],
    }] });
    await settle();
    const mark = () => element.querySelector<HTMLElement>('.mark');
    expect(api.page).toHaveBeenLastCalledWith(4);
    expect(mark()!.style.top).toBe('20%');

    element.querySelector<HTMLButtonElement>('app-review-sheet button[aria-label="Next page"]')!.click();
    await settle();
    expect(mark()).toBeNull();

    element.querySelector<HTMLButtonElement>('.note button.link')!.click();
    await settle();
    await settle();
    expect(mark()!.style.top).toBe('20%');
  });

  it('says in plain lines what was read, and lets a sentence be marked as doing nothing', async () => {
    const review = fixture.debugElement.injector.get(ReviewService);
    review.store.open({ ...structuredClone(draft), entries: [{
      id: 'feats:0', kind: 'feats', page: 3, status: 'check',
      entry: { key: 'ash', name: 'Ash', description: 'x', effects: [{ key: 'e', name: 'Ash', baseValue: 0,
        senses: [{ kind: 'darkvision', rangeFeet: 60 }] }] },
      notes: [{ kind: 'unmapped-mechanic', field: 'description', detail: 'You glow.', sentence: 'You glow.' }],
    }] });
    await settle();
    expect(element.querySelector('.reads')!.textContent).toContain('Darkvision 60 ft');

    await press('No effect on the sheet');

    expect(review.store.state().draft!.entries[0]!.status).toBe('good');
  });

  it('asks for a yes or no on a proposed rule, apart from what needs checking', async () => {
    const review = fixture.debugElement.injector.get(ReviewService);
    review.store.open({ ...structuredClone(draft), entries: [{
      id: 'feats:0', kind: 'feats', page: 3, status: 'check',
      entry: { key: 'ash', name: 'Ash', description: 'x' },
      notes: [{ kind: 'unmapped-mechanic', field: 'description', detail: 'You are quick.', sentence: 'You are quick.',
        proposal: { effect: { speeds: [{ kind: 'walk', speedDelta: 5 }] } } }],
    }] });
    await settle();
    expect(element.querySelector('.filters')!.textContent).toContain('Confirm');
    expect(element.querySelector('.note')!.textContent).toContain('Proposed: +5 ft speed');

    await press('Accept');

    expect(review.store.state().draft!.entries[0]!.status).toBe('good');
  });

  it('accepts every proposal of an entry with one press', async () => {
    const review = fixture.debugElement.injector.get(ReviewService);
    const doubt = (sentence: string) => ({
      kind: 'unmapped-mechanic' as const, field: 'description', detail: sentence, sentence, proposal: {},
    });
    review.store.open({ ...structuredClone(draft), entries: [{
      id: 'feats:0', kind: 'feats', page: 3, status: 'check', entry: { key: 'ash', name: 'Ash', description: 'x' },
      notes: [doubt('One.'), doubt('Two.')],
    }] });
    await settle();

    await press('Accept all 2');

    expect(review.store.state().draft!.entries[0]!.status).toBe('good');
  });

  it('reads a box into a number field as a number', async () => {
    const review = fixture.debugElement.injector.get(ReviewService);
    element.querySelector<HTMLInputElement>('input[type="number"]')!.dispatchEvent(new Event('focus'));

    review.target()!.write('Level 3', false);

    expect(review.selected()!.entry['spellLevel']).toBe(3);
  });

  it('asks before importing with entries unchecked, then hands the pack to Packs', async () => {
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);

    await press('Import');
    expect(element.querySelector('.confirm')!.textContent).toContain('1 still need checking');
    await press('Import anyway');

    const importing = TestBed.inject(RulebookService).importing!;
    expect(JSON.parse(importing.contents).spells).toHaveLength(1);
    expect(navigate).toHaveBeenCalledWith(['/packs']);
  });
});
