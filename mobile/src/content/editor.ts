import { createContext, useContext } from 'react';

import type { Edit, FormOption, RowStep } from '../../../shared/authoring/form';
import type { Ref } from '../../../shared/models/ContentPack';

/** What a field or a part at any depth can ask of the form it is in. */
export interface Editor {
  edit: (edit: Edit) => void;
  /** Opens the page of the record at the end of the path. */
  open: (path: RowStep[]) => void;
  /** The classes whose spell table can be taken. */
  tables: FormOption[];
  sameTableAs: (ref: Ref) => void;
}

export const EditorContext = createContext<Editor>({
  edit: () => {},
  open: () => {},
  tables: [],
  sameTableAs: () => {},
});

export function useEditor(): Editor {
  return useContext(EditorContext);
}
