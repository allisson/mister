export const qualities = ["auto", "high", "saver"] as const;
export type Quality = (typeof qualities)[number];

export interface Detail {
  /** Most pixels of the canvas for each pixel of the page. */
  pixelRatio: number;
  hasShadows: boolean;
  framesPerSecond?: number;
}

const high: Detail = { pixelRatio: 2, hasShadows: true };
const levels: readonly Detail[] = [
  high,
  { pixelRatio: 1.5, hasShadows: false },
  { pixelRatio: 1, hasShadows: false },
];
const saver: Detail = { pixelRatio: 1, hasShadows: false, framesPerSecond: 30 };

const sampleSize = 60;
/** Slower than this, on average, and the picture gets simpler. */
const slowest = 1 / 40;

/** Chooses how much to draw. The automatic one gets simpler while the device cannot keep up. */
export class QualityControl {
  private level = 0;
  private total = 0;
  private count = 0;

  constructor(readonly quality: Quality) {}

  get detail(): Detail {
    if (this.quality === "saver") return saver;
    return this.quality === "high" ? high : (levels[this.level] ?? high);
  }

  /** Takes the seconds since the last frame, and says whether the detail changed. */
  measure(seconds: number): boolean {
    // A page that was hidden is not slow.
    if (this.quality !== "auto" || seconds > 0.5) return false;
    this.total += seconds;
    if (++this.count < sampleSize) return false;
    const isSlow = this.total / this.count > slowest && this.level < levels.length - 1;
    this.total = 0;
    this.count = 0;
    if (isSlow) this.level++;
    return isSlow;
  }
}
