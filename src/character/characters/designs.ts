/** What each character is called, how big it stands, and how it closes a tab. */
import type { CharacterDesignId } from '../../shared/types';
import type { Vec } from '../CharacterPhysics';

export interface CloseMove {
  /** Length of the whole move on a first visit. */
  seconds: number;
  /** How far through it (0..1) the tab should go. */
  at: number;
}

export interface DesignInfo {
  label: string;
  desc: string;
  /** Size on a page, relative to the classic character. */
  scale: number;
  /** Where it stops, measured from the centre of the X. null = the classic spot beside it. */
  park: Vec | null;
  accent: string;
  /** Background of the stretch label; white text goes on it. */
  outline: string;
  /** Its own way of closing a tab. null = reach up and tap the X. */
  close: CloseMove | null;
  /** Wears the colors, hats and accessories from the collection. */
  dressable: boolean;
}

export const DESIGN_INFO: Record<CharacterDesignId, DesignInfo> = {
  tablin: {
    label: 'Tablin',
    desc: 'Walks over and taps the X. Wears colors and hats.',
    scale: 1,
    park: null,
    accent: '#e8772a',
    outline: '#8a4316',
    close: null,
    dressable: true,
  },
  dot: {
    label: 'Classic',
    desc: 'A dot that glides over and presses the X.',
    scale: 0.6,
    park: { x: 0, y: 0 },
    accent: '#8a8a8a',
    outline: '#222222',
    close: { seconds: 1.25, at: 0.72 },
    dressable: false,
  },
  'fairy-frog': {
    label: 'Fairy frog',
    desc: 'Flies in and waves its wand.',
    scale: 1.65,
    park: { x: -80, y: 38 },
    accent: '#7ba32e',
    outline: '#3f5c17',
    close: { seconds: 1.4, at: 0.86 },
    dressable: false,
  },
  'walking-fish': {
    label: 'Walking fish',
    desc: 'Walks up and kicks the X.',
    scale: 1.65,
    park: { x: -84, y: 40 },
    accent: '#3b8794',
    outline: '#1f4a54',
    close: { seconds: 1.2, at: 0.84 },
    dressable: false,
  },
};
