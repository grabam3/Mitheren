export interface ROIBox {
  id: number;
  x: number;
  y: number;
  w: number;
  h: number;
  midiNote: number;
  noteName: string;
  scaleDegree: number;
  lastTriggerTime: number;
  /** Normalized sub-areas to ignore (e.g. black keys lying over a white key). */
  excludes?: Array<{ x: number; y: number; w: number; h: number }>;
}

export interface MotionSettings {
  fpsDial: number;
  thresholdDial: number;
  cooldownDial: number;
}

export class MotionDetector {
  private video: HTMLVideoElement;
  private roiBoxes: Map<number, ROIBox> = new Map();
  private nextROIId: number = 0;

  private settings: MotionSettings = {
    fpsDial: 50,
    thresholdDial: 50,
    cooldownDial: 50,
  };

  private analysisCanvas: OffscreenCanvas;
  private analysisCtx: OffscreenCanvasRenderingContext2D;
  private prevFrameData: Uint8ClampedArray | null = null;
  private frameBuffer: ImageData;

  private fps: number = 10;
  private threshold: number = 18;
  private cooldownMs: number = 900;

  private isRunning: boolean = false;
  private frameTimestamp: number = 0;
  private frameInterval: number = 1000 / this.fps;

  private motionCallbacks: Map<number, (roiBox: ROIBox, motionScore: number) => void> = new Map();

  constructor(video: HTMLVideoElement) {
    this.video = video;
    this.analysisCanvas = new OffscreenCanvas(160, 120);
    this.analysisCtx = this.analysisCanvas.getContext('2d')!;
    this.frameBuffer = this.analysisCtx.createImageData(160, 120);
  }

  /**
   * Create a new ROI box with a given MIDI note and scale info.
   */
  public createROI(
    x: number,
    y: number,
    w: number,
    h: number,
    midiNote: number,
    noteName: string,
    scaleDegree: number
  ): ROIBox {
    const roiBox: ROIBox = {
      id: this.nextROIId++,
      x,
      y,
      w,
      h,
      midiNote,
      noteName,
      scaleDegree,
      lastTriggerTime: 0,
    };
    this.roiBoxes.set(roiBox.id, roiBox);
    return roiBox;
  }

  /**
   * Delete an ROI by ID.
   */
  public deleteROI(id: number): void {
    this.roiBoxes.delete(id);
    this.motionCallbacks.delete(id);
  }

  /**
   * Delete every ROI (used when switching layouts).
   */
  public clearROIs(): void {
    this.roiBoxes.clear();
    this.motionCallbacks.clear();
  }

  /**
   * Get all ROI boxes.
   */
  public getROIs(): ROIBox[] {
    return Array.from(this.roiBoxes.values());
  }

  /**
   * Update ROI position/size.
   */
  public updateROI(id: number, x: number, y: number, w: number, h: number): void {
    const roi = this.roiBoxes.get(id);
    if (roi) {
      roi.x = x;
      roi.y = y;
      roi.w = w;
      roi.h = h;
    }
  }

  /**
   * Register a motion callback for a specific ROI.
   */
  public onMotion(roiId: number, callback: (roiBox: ROIBox, motionScore: number) => void): void {
    this.motionCallbacks.set(roiId, callback);
  }

  /**
   * Update settings and recalculate fps/threshold/cooldown.
   */
  public updateSettings(fpsDial: number, thresholdDial: number, cooldownDial: number): void {
    this.settings.fpsDial = fpsDial;
    this.settings.thresholdDial = thresholdDial;
    this.settings.cooldownDial = cooldownDial;
    this.recalculateParams();
  }

  /**
   * Linear interpolation: lerp(min, max, t) where t ∈ [0, 1]
   */
  private lerp(min: number, max: number, t: number): number {
    return min + (max - min) * t;
  }

  /**
   * Recalculate fps, threshold, cooldown from dial values.
   * Dial 0 = fast/sensitive; Dial 100 = slow/conservative.
   */
  private recalculateParams(): void {
    const t = this.settings.fpsDial / 100;
    this.fps = this.lerp(15, 6, t);
    this.threshold = this.lerp(10, 35, t);
    this.cooldownMs = this.lerp(350, 1800, t);
    this.frameInterval = 1000 / this.fps;
  }

  /**
   * Start the motion detection loop.
   */
  public start(): void {
    if (this.isRunning) return;
    this.isRunning = true;
    this.frameTimestamp = performance.now();
    this.detectMotion();
  }

  /**
   * Stop the motion detection loop.
   */
  public stop(): void {
    this.isRunning = false;
  }

  /**
   * Main motion detection loop (requestAnimationFrame).
   */
  private detectMotion = (): void => {
    if (!this.isRunning) return;
    requestAnimationFrame(this.detectMotion);

    const now = performance.now();
    if (now - this.frameTimestamp < this.frameInterval) return;
    this.frameTimestamp = now;

    // Draw current video frame to analysis canvas
    try {
      this.analysisCtx.drawImage(this.video, 0, 0, 160, 120);
    } catch {
      return; // Video not ready
    }

    const currentFrameData = this.analysisCtx.getImageData(0, 0, 160, 120);
    const currentPixels = currentFrameData.data;

    // Compute grayscale for all pixels
    const grayscale = new Uint8ClampedArray(160 * 120);
    for (let i = 0; i < currentPixels.length; i += 4) {
      const r = currentPixels[i];
      const g = currentPixels[i + 1];
      const b = currentPixels[i + 2];
      grayscale[i / 4] = Math.round(0.299 * r + 0.587 * g + 0.114 * b);
    }

    // Check motion for each ROI
    if (this.prevFrameData) {
      for (const roiBox of this.roiBoxes.values()) {
        const motionScore = this.computeROIMotion(grayscale, this.prevFrameData, roiBox);
        const now = performance.now();

        if (
          motionScore > this.threshold &&
          now - roiBox.lastTriggerTime > this.cooldownMs
        ) {
          roiBox.lastTriggerTime = now;
          const callback = this.motionCallbacks.get(roiBox.id);
          if (callback) {
            callback(roiBox, motionScore);
          }
        }
      }
    }

    this.prevFrameData = grayscale;
  };

  /**
   * Compute Mean Absolute Difference (MAD) for a specific ROI region.
   * Converts ROI normalized coords (0–1) to analysis canvas pixel coords (0–160, 0–120).
   */
  private computeROIMotion(
    currentGray: Uint8ClampedArray,
    prevGray: Uint8ClampedArray,
    roi: ROIBox
  ): number {
    const canvasW = 160;
    const canvasH = 120;

    // Map ROI normalized coords to canvas pixels
    const x = Math.round(roi.x * canvasW);
    const y = Math.round(roi.y * canvasH);
    const w = Math.round(roi.w * canvasW);
    const h = Math.round(roi.h * canvasH);

    const excludes = (roi.excludes ?? []).map((r) => ({
      x0: Math.round(r.x * canvasW),
      y0: Math.round(r.y * canvasH),
      x1: Math.round((r.x + r.w) * canvasW),
      y1: Math.round((r.y + r.h) * canvasH),
    }));

    let sumDiff = 0;
    let pixelCount = 0;

    for (let py = Math.max(0, y); py < y + h && py < canvasH; py++) {
      for (let px = Math.max(0, x); px < x + w && px < canvasW; px++) {
        if (excludes.length && excludes.some((e) => px >= e.x0 && px < e.x1 && py >= e.y0 && py < e.y1)) {
          continue;
        }
        const idx = py * canvasW + px;
        const diff = Math.abs(currentGray[idx] - prevGray[idx]);
        sumDiff += diff;
        pixelCount++;
      }
    }

    return pixelCount > 0 ? sumDiff / pixelCount : 0;
  }
}
