import { create } from 'zustand';
import { useUi } from '../app/store';

/** Lets any module open the assistant with a prepared (not auto-sent) question. */
interface AiBus {
  draft?: { text: string; seq: number };
  setDraft: (text: string) => void;
}

let seq = 0;
export const useAiBus = create<AiBus>((set) => ({
  draft: undefined,
  setDraft: (text) => set({ draft: { text, seq: ++seq } }),
}));

export function askAssistant(text: string): void {
  useAiBus.getState().setDraft(text);
  useUi.getState().toggleAi(true);
}
