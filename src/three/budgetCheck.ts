// @node: F17.14
// Dev-only check of the 3D budget (design 16, R14.4): after each drawn frame the scene passes the renderer's numbers;
// the first frame over 100 draw calls or 200,000 triangles logs one warning, and the frame at 3 s of drawn time logs one
// info line with the numbers. Production builds never call it (the callers sit behind import.meta.env.DEV). Pure apart
// from the log function it is given.
import { SCREEN4_3D } from '../config/screen4Limits';

export interface BudgetCheck {
  /** One drawn frame: its draw calls and triangles, and the drawn time so far in ms. */
  frame(calls: number, triangles: number, shownMs: number): void;
}

export function createBudgetCheck(screen: string, log: (level: 'info' | 'warn', line: string) => void): BudgetCheck {
  let warned = false;
  let reported = false;
  return {
    frame(calls, triangles, shownMs) {
      if (!warned && (calls > SCREEN4_3D.drawCallBudget || triangles > SCREEN4_3D.triangleBudget)) {
        warned = true;
        log('warn', `[${screen}] over the 3D budget: ${calls} draw calls (max ${SCREEN4_3D.drawCallBudget}), ${triangles} triangles (max ${SCREEN4_3D.triangleBudget})`);
      }
      if (!reported && shownMs >= 3000) {
        reported = true;
        log('info', `[${screen}] budget ${calls} draw calls, ${triangles} triangles`);
      }
    },
  };
}

export const consoleBudgetLog = (level: 'info' | 'warn', line: string): void => { if (level === 'warn') console.warn(line); else console.info(line); };
