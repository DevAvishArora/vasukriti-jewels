import { create } from 'zustand';
import type { Product } from '@/types';

/** What the last "Add to bag" put in, for the confirmation panel. */
export interface AddedToBag {
  product: Product;
  /** How many pieces this tap added. */
  added: number;
  /** The bag's quantity of this product now. */
  quantity: number;
  /** Set when stock stopped part of the add: the stock it was limited to. */
  limitedTo: number | null;
  /** Increases with every add, so a second add of the same piece shows the panel afresh. */
  id: number;
}

interface BagUiStore {
  /** Whether the bag drawer is open (the header draws it; anything may open it). */
  drawerOpen: boolean;
  setDrawerOpen: (open: boolean) => void;
  added: AddedToBag | null;
  showAdded: (entry: Omit<AddedToBag, 'id'>) => void;
  clearAdded: () => void;
}

let addCount = 0;

/** The bag's on-screen state: the drawer and the "added to your bag" confirmation. Not saved. */
export const useBagUi = create<BagUiStore>()((set) => ({
  drawerOpen: false,
  setDrawerOpen: (open) => set({ drawerOpen: open }),
  added: null,
  showAdded: (entry) => {
    addCount += 1;
    set({ added: { ...entry, id: addCount } });
  },
  clearAdded: () => set({ added: null }),
}));
