// @node: F17.3
// Every way off Screen 4 (and later Screen 5) goes through here: save the session in the browser first, then move.
// The save never throws (saveNowInBrowser returns a result), so the move always happens.
import { saveNowInBrowser } from '../screen3/saveActions';

export function leave(move: () => void, save: () => unknown = saveNowInBrowser): void {
  try {
    save();
  } finally {
    move();
  }
}
