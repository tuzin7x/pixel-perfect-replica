export type BrainCanvas = {
  reset(sources: number[], color: string): void;
  step(source: number, fraction: number): void;
  complete(category: string, entered: boolean): void;
  dispose(): void;
};
export function startBrain(canvas: HTMLCanvasElement): BrainCanvas;
