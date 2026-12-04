type Step = { st: 'wait' | 'ok' | 'bad'; lab: string; val: string };
export type BrainReading = { steps: Step[]; none: boolean; ent?: boolean; prob?: number; mkt?: number; ev?: number };
export function startBrain(canvas: HTMLCanvasElement, reading: { current: BrainReading }): () => void;
