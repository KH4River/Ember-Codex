import type { MatDialog } from '@angular/material/dialog';
import { firstValueFrom } from 'rxjs';

import type { CreatedItem } from '@/models/CustomItem';

/** Opens the item form over the page and gives back what was saved, if any.
 *  The form is loaded when asked for: most visits never write an item. */
export async function writeItem(dialog: MatDialog): Promise<CreatedItem | undefined> {
  const { EntryDialog } = await import('./entry-dialog');
  const ref = dialog.open<InstanceType<typeof EntryDialog>, undefined, CreatedItem>(EntryDialog, {
    width: '52rem',
    maxWidth: '95vw',
  });
  return firstValueFrom(ref.afterClosed());
}
