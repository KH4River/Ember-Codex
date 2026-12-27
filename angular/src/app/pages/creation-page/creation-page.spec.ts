import { ComponentFixture, TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { AuthoringOptions, PackEntrySummary } from '@/models/Authoring';
import type { PackItem } from '@/models/ContentPack';
import type { PackSummary } from '@/models/PackSummary';
import { DatabaseService } from '@/shell/database.service';

import { CreationPage } from './creation-page';

const options: AuthoringOptions = {
  abilities: ['STR', 'DEX'],
  categories: ['simple_melee'],
  damageTypes: ['fire'],
  masteries: [],
  properties: [],
  rollScopes: [],
  grantKinds: [],
  ammunition: [],
  rows: {
    class: [],
    subclass: [],
    feature: [],
    feat: [],
    spell: [],
    item: [],
    skill: [],
    tool: [],
    language: [],
    condition: [],
    effect: [],
    resource: [],
    invocation: [],
    metamagic: [],
  },
};

const own: PackSummary = {
  slug: 'mine',
  name: 'My homebrew',
  version: '1.0.0',
  locale: 'en',
  importedAt: '',
  supersededBy: null,
  license: null,
  attribution: null,
  isOwn: true,
};
const srd: PackSummary = { ...own, slug: 'srd', name: 'SRD', isOwn: false };

const summary = (ref: string, name: string): PackEntrySummary => ({
  kind: 'item',
  ref: ref as PackEntrySummary['ref'],
  name,
  pack: ref.slice(0, ref.indexOf('/')),
  className: null,
  itemType: 'other',
});

const lamp: PackItem = {
  key: 'lamp',
  name: 'Lamp',
  weight: 2,
  costCp: 0,
  requiresAttunement: false,
};

/** The page over a database that answers from memory. */
describe('CreationPage', () => {
  const database = {
    listPacks: vi.fn(),
    listPackEntries: vi.fn(),
    listAuthoringOptions: vi.fn(),
    loadPackEntry: vi.fn(),
    savePackEntry: vi.fn(),
    deletePackEntry: vi.fn(),
  };
  let fixture: ComponentFixture<CreationPage>;

  const root = (): HTMLElement => fixture.nativeElement as HTMLElement;
  const settle = async (): Promise<void> => {
    await new Promise((done) => setTimeout(done));
    await fixture.whenStable();
  };
  const button = (label: string): HTMLButtonElement => {
    const all = [...root().querySelectorAll('button'), ...document.querySelectorAll('.mat-mdc-menu-item')];
    const found = all.find((each) => (each.textContent ?? '').trim().endsWith(label));
    if (found === undefined) throw new Error(`no button "${label}"`);
    return found as HTMLButtonElement;
  };
  const press = async (label: string): Promise<void> => {
    button(label).click();
    await settle();
  };
  /** The box under a label. */
  const box = (label: string): HTMLInputElement => {
    const field = [...root().querySelectorAll('mat-form-field')].find((each) =>
      (each.querySelector('mat-label')?.textContent ?? '').includes(label)
    );
    return field!.querySelector('input')!;
  };
  const type = async (label: string, value: string): Promise<void> => {
    const field = box(label);
    field.value = value;
    field.dispatchEvent(new Event('input'));
    await settle();
  };

  beforeEach(async () => {
    vi.clearAllMocks();
    document.querySelectorAll('.cdk-overlay-container').forEach((each) => each.remove());
    database.listPacks.mockResolvedValue([own, srd]);
    database.listPackEntries.mockResolvedValue([
      summary('mine/lamp', 'Lamp'),
      summary('srd/rope', 'Rope'),
    ]);
    database.listAuthoringOptions.mockResolvedValue(options);
    database.loadPackEntry.mockResolvedValue(lamp);
    await TestBed.configureTestingModule({
      imports: [CreationPage],
      providers: [{ provide: DatabaseService, useValue: database }],
    }).compileComponents();
    fixture = TestBed.createComponent(CreationPage);
    await settle();
  });

  it('lists what the player made and shows how it reads', async () => {
    await press('Items 1expand_more');
    expect(root().textContent).not.toContain('Rope');

    await press('My homebrew');

    expect(root().querySelector('.preview-name')?.textContent).toBe('Lamp');
    expect(button('Edit')).toBeDefined();
    expect(button('Delete')).toBeDefined();
  });

  it('saves a new item into a pack named in the form', async () => {
    database.savePackEntry.mockResolvedValue({ ok: true, ref: 'fresh/key' });
    database.listPacks.mockResolvedValue([srd]);
    await press('New');
    await press('Item');

    await type('Pack name', 'Fresh');
    await type('Name', 'Rusty Key');
    await press('Save');

    expect(database.savePackEntry.mock.calls[0]![0]).toMatchObject({
      target: { newPack: { name: 'Fresh', version: '1.0.0' } },
      kind: 'item',
      entry: { name: 'Rusty Key' },
    });
  });

  it('says what is missing instead of saving', async () => {
    await press('New');
    await press('Item');

    await press('Save');

    expect(root().querySelector('[role="alert"]')?.textContent).toContain('Name is empty.');
    expect(database.savePackEntry).not.toHaveBeenCalled();
  });

  it('adds a part from the menu and opens the record it makes', async () => {
    await press('New');
    await press('Item');

    await press('What does it do?');
    await press('Effects');

    expect(root().querySelector('.record-head')?.getAttribute('aria-expanded')).toBe('true');
    expect(root().querySelector('.path')?.textContent).toContain('Unnamed');
  });

  it('asks before typed work is thrown away', async () => {
    await press('New');
    await press('Item');
    await type('Name', 'Rusty Key');

    const leaving = fixture.componentInstance.mayLeave();
    await settle();
    await press('Keep editing');

    await expect(leaving).resolves.toBe(false);
    expect(box('Name').value).toBe('Rusty Key');
  });

  it('says who uses an entry that cannot be deleted', async () => {
    database.deletePackEntry.mockResolvedValue({ ok: false, problems: ['Used by Aria'] });
    await press('Items 1expand_more');
    await press('My homebrew');

    await press('Delete');
    button('Cancel');
    const [, confirm] = [...root().querySelectorAll<HTMLButtonElement>('.danger')];
    confirm!.click();
    await settle();

    expect(root().textContent).toContain('Used by Aria');
  });
});
