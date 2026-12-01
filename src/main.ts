import { Synth, PolySynth, Transport, Midi, start as toneStart, getContext } from 'tone';
import { MotionDetector, type ROIBox } from './detector.js';
import { createFlashController, type FlashController } from './flashController.js';
import { createToggle, type Toggle } from './panelToggle.js';
import {
  buildKeyboardLayout,
  octaveRange,
  fullPianoRange,
  type Rect,
  type KeyboardOrientation,
} from './keyboardLayout.js';

let detector: MotionDetector;
let videoElement: HTMLVideoElement;
let overlayCanvas: HTMLCanvasElement;
let overlayCtx: CanvasRenderingContext2D;

// ROI state
let roiBoxes: Map<number, ROIBox> = new Map();
let selectedROIId: number | null = null;
let isDragging: boolean = false;
let dragMode: 'move' | 'resize' = 'move';
let dragStart: { x: number; y: number } = { x: 0, y: 0 };
let roiChanged: boolean = false;

// MIDI synth (single PolySynth)
let synth: PolySynth;
let toneInitialized: boolean = false;

// Camera lifecycle
let currentStream: MediaStream | null = null;

// Camera-view / ROI-edit toggle
let roiEditModeOn: boolean = false;
let cameraPlaceholder: HTMLDivElement;
let roiToggleButton: HTMLButtonElement;

// MIDI activity feedback (pulses the placeholder logo on trigger)
let logoFlash: FlashController;

// Settings panel (behind the gear icon)
let settingsPanel: HTMLDivElement;
let settingsToggle: Toggle;

// ROI layout: the original 8-box grid, or piano-key-shaped ROIs
type LayoutMode = 'grid' | 'keyboard';
let layoutMode: LayoutMode = 'grid';
let keyboardRange = octaveRange(4, 1);
let keyboardOrientation: KeyboardOrientation = 'horizontal';
const DEFAULT_KEYBOARD_FRAMES: Record<KeyboardOrientation, Rect> = {
  horizontal: { x: 0.02, y: 0.55, w: 0.96, h: 0.4 },
  // Sideways keys are long bars across the view; leave a margin on the right
  // so the settings gear doesn't sit on top of them.
  sideways: { x: 0.03, y: 0.03, w: 0.86, h: 0.94 },
};
let keyboardFrame: Rect = { ...DEFAULT_KEYBOARD_FRAMES.horizontal };
// ROI ids in the same order buildKeyboardLayout returns keys, so the frame can
// be moved/scaled by updating ROIs in place instead of recreating them.
let keyboardROIIds: number[] = [];
const KEY_FLASH_MS = 180;

// C Major scale notes
const C_MAJOR_NOTES = [
  { name: 'C', degree: 1, midi: 60 },  // C4
  { name: 'D', degree: 2, midi: 62 },  // D4
  { name: 'E', degree: 3, midi: 64 },  // E4
  { name: 'F', degree: 4, midi: 65 },  // F4
  { name: 'G', degree: 5, midi: 67 },  // G4
  { name: 'A', degree: 6, midi: 69 },  // A4
  { name: 'B', degree: 7, midi: 71 },  // B4
  { name: 'C', degree: 8, midi: 72 },  // C5
];

// ============================================================================
// INITIALIZATION
// ============================================================================

async function initializeTone(): Promise<void> {
  console.log('[Tone] Initializing...');
  await toneStart();
  synth = new PolySynth(Synth, {
    oscillator: { type: 'triangle' },
    envelope: { attack: 0.005, decay: 0.1, sustain: 0.3, release: 0.5 },
  }).toDestination();
  console.log('[Tone] Synth ready');
}

async function ensureToneInitialized(): Promise<void> {
  if (!toneInitialized) {
    await initializeTone();
    toneInitialized = true;
  } else {
    await toneStart();
  }
}

async function requestCamera(): Promise<MediaStream | null> {
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { width: { ideal: 1280 }, height: { ideal: 720 } },
    });
    videoElement.srcObject = stream;
    console.log('[Camera] Stream acquired');
    return stream;
  } catch (error) {
    console.error('[Camera] Access denied:', error);
    return null;
  }
}

function initializeApp(): void {
  console.log('[App] Initializing...');

  videoElement = document.getElementById('video') as HTMLVideoElement;
  overlayCanvas = document.getElementById('overlay') as HTMLCanvasElement;
  overlayCtx = overlayCanvas.getContext('2d')!;
  cameraPlaceholder = document.getElementById('cameraPlaceholder') as HTMLDivElement;

  if (!videoElement || !overlayCanvas) {
    console.error('[App] Missing video or overlay canvas in HTML');
    return;
  }

  console.log('[App] Elements found', { videoElement, overlayCanvas });

  const placeholderLogoElement = document.getElementById('placeholderLogo') as HTMLDivElement;
  logoFlash = createFlashController(placeholderLogoElement, 'pulse', 200);

  settingsPanel = document.getElementById('controls') as HTMLDivElement;
  const settingsToggleButton = document.getElementById('settingsToggle') as HTMLButtonElement;
  settingsToggle = createToggle((isOpen) => {
    settingsPanel.classList.toggle('hidden', !isOpen);
    settingsToggleButton.setAttribute('aria-expanded', String(isOpen));
  });
  settingsToggleButton.addEventListener('click', () => settingsToggle.toggle());

  // Motion detector only needs the <video> element reference, not an active
  // stream, so it can be created before the camera is ever requested.
  detector = new MotionDetector(videoElement);
  (window as any).detector = detector;
  console.log('[Detector] Created');

  // Initialize ROIs for the current layout (8-box grid by default)
  rebuildROIs();
  bindKeyboardControls();

  // Update canvas size and redraw on window resize
  window.addEventListener('resize', () => {
    updateCanvasSize();
    refreshAutoRange();
  });
  updateCanvasSize();

  // ROI interaction listeners (no-op while roiEditModeOn is false).
  // Pointer events so dragging works with touch as well as a mouse.
  overlayCanvas.addEventListener('pointerdown', handleROIMouseDown);
  document.addEventListener('pointermove', handleROIMouseMove);
  document.addEventListener('pointerup', handleROIMouseUp);
  document.addEventListener('pointercancel', handleROIMouseUp);

  // Control listeners
  const startButton = document.getElementById('startButton') as HTMLButtonElement;
  const roiToggleButtonEl = document.getElementById('roiToggleButton') as HTMLButtonElement;
  const fpsDial = document.getElementById('fpsDial') as HTMLInputElement;
  const thresholdDial = document.getElementById('thresholdDial') as HTMLInputElement;
  const cooldownDial = document.getElementById('cooldownDial') as HTMLInputElement;

  if (startButton) {
    startButton.addEventListener('click', handleStartClick);
    console.log('[UI] Start button bound');
  }
  if (roiToggleButtonEl) {
    roiToggleButton = roiToggleButtonEl;
    roiToggleButton.addEventListener('click', toggleRoiEditMode);
    console.log('[UI] ROI toggle button bound');
  }
  if (fpsDial) fpsDial.addEventListener('input', updateSettings);
  if (thresholdDial) thresholdDial.addEventListener('input', updateSettings);
  if (cooldownDial) cooldownDial.addEventListener('input', updateSettings);

  // Camera stays off, ROIs stay hidden behind the placeholder, until Start is pressed
  applyRoiEditModeToDOM();

  // Start render loop (draws ROI boxes only while roiEditModeOn is true)
  renderLoop();
  console.log('[App] Render loop started');
}

// ============================================================================
// CAMERA VIEW / ROI EDIT TOGGLE
// ============================================================================

function toggleRoiEditMode(): void {
  roiEditModeOn = !roiEditModeOn;
  applyRoiEditModeToDOM();
}

/**
 * Camera and ROIs (grid or keyboard alike) only show while adjusting.
 */
function applyRoiEditModeToDOM(): void {
  videoElement.classList.toggle('hidden', !roiEditModeOn);
  overlayCanvas.classList.toggle('hidden', !roiEditModeOn);
  overlayCanvas.classList.toggle('editing', roiEditModeOn);
  cameraPlaceholder.classList.toggle('hidden', roiEditModeOn);
  roiToggleButton.textContent = roiEditModeOn ? 'Hide Camera' : 'Adjust ROIs';

  updateCanvasSize();
}

/** The camera view's box. Uses #app, which the video fills, so it's valid even while the video is hidden. */
function getViewRect(): DOMRect {
  return document.getElementById('app')!.getBoundingClientRect();
}

// ============================================================================
// ROI INITIALIZATION & GRID LAYOUT
// ============================================================================

function rebuildROIs(): void {
  detector.clearROIs();
  roiBoxes.clear();
  keyboardROIIds = [];
  selectedROIId = null;
  isDragging = false;

  if (layoutMode === 'keyboard') {
    initializeKeyboardROIs();
  } else {
    initializeROIBoxes();
  }
}

function initializeROIBoxes(): void {
  // 2x4 grid layout
  const cols = 2;
  const rows = 4;
  const roiW = 0.4;  // 40% of video width
  const roiH = 0.2;  // 20% of video height
  const padX = 0.05;
  const padY = 0.05;

  let roiIndex = 0;
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const x = padX + col * (roiW + padX);
      const y = padY + row * (roiH + padY);

      const note = C_MAJOR_NOTES[roiIndex];
      const roi = detector.createROI(x, y, roiW, roiH, note.midi, note.name, note.degree);
      roiBoxes.set(roi.id, roi);
      detector.onMotion(roi.id, playROI);

      roiIndex++;
    }
  }

  console.log(`[ROI] Initialized ${roiIndex} grid boxes`);
}

function initializeKeyboardROIs(): void {
  const keys = buildKeyboardLayout(keyboardRange.min, keyboardRange.max, keyboardFrame, keyboardOrientation);
  for (const key of keys) {
    // scaleDegree holds the octave here, so labels read "C4", "F♯3", ...
    const roi = detector.createROI(key.x, key.y, key.w, key.h, key.midiNote, key.noteName, key.octave);
    roi.excludes = key.excludes;
    roiBoxes.set(roi.id, roi);
    keyboardROIIds.push(roi.id);
    detector.onMotion(roi.id, playROI);
  }

  updateKeyCountLabel(keys.length);
  console.log(`[ROI] Initialized ${keys.length} keyboard keys (MIDI ${keyboardRange.min}–${keyboardRange.max})`);
}

/** Re-lay out the existing keyboard ROIs after the frame moved or was scaled. */
function applyKeyboardFrame(): void {
  if (refreshAutoRange()) {
    syncKeyboardDials();
    return;
  }
  const keys = buildKeyboardLayout(keyboardRange.min, keyboardRange.max, keyboardFrame, keyboardOrientation);
  keys.forEach((key, i) => {
    const roi = roiBoxes.get(keyboardROIIds[i]);
    if (!roi) return;
    detector.updateROI(roi.id, key.x, key.y, key.w, key.h);
    roi.excludes = key.excludes;
  });
  syncKeyboardDials();
}

function playROI(roiBox: ROIBox): void {
  if (Transport.state !== 'started') return;
  const freq = Midi(roiBox.midiNote).toFrequency();
  synth.triggerAttackRelease(freq, '8n');
  logoFlash.trigger();
}

// ============================================================================
// PIANO KEYBOARD LAYOUT: CONTROLS
// ============================================================================

function getSelectValue(id: string): string {
  return (document.getElementById(id) as HTMLSelectElement).value;
}

// Smallest white key that is still comfortable to play: at least 48 screen px,
// and at least 8 px of the detector's 160×120 analysis frame.
const MIN_WHITE_KEY_SCREEN_PX = 48;
const MIN_WHITE_KEY_ANALYSIS_PX = 8;

/** How many octaves fit along the keyboard frame at a playable key size. */
function autoOctaveCount(): number {
  const view = getViewRect();
  const sideways = keyboardOrientation === 'sideways';
  // Keys are laid out along the frame's width (horizontal) or height (sideways).
  const viewLength = (sideways ? view.height : view.width) || (sideways ? window.innerHeight : window.innerWidth);
  const frameLength = sideways ? keyboardFrame.h : keyboardFrame.w;
  const analysisLength = sideways ? 120 : 160;
  const minKeyFraction = Math.max(MIN_WHITE_KEY_SCREEN_PX / viewLength, MIN_WHITE_KEY_ANALYSIS_PX / analysisLength);
  const whiteKeysThatFit = Math.floor(frameLength / minKeyFraction);
  // n octaves (plus the top C) use 7n + 1 white keys.
  return clamp(Math.floor((whiteKeysThatFit - 1) / 7), 1, 7);
}

function isAutoOctaves(): boolean {
  return getSelectValue('rangeModeSelect') === 'octaves' && getSelectValue('octaveCountSelect') === 'auto';
}

function readKeyboardRange(): { min: number; max: number } {
  if (getSelectValue('rangeModeSelect') === 'full') return fullPianoRange();
  const countValue = getSelectValue('octaveCountSelect');
  const count = countValue === 'auto' ? autoOctaveCount() : Number(countValue);
  return octaveRange(Number(getSelectValue('startOctaveSelect')), count);
}

/** In Auto mode, rebuild the keys if the screen or frame size changed how many octaves fit. Returns true if it rebuilt. */
function refreshAutoRange(): boolean {
  if (layoutMode !== 'keyboard' || !isAutoOctaves()) return false;
  const next = readKeyboardRange();
  if (next.min === keyboardRange.min && next.max === keyboardRange.max) return false;
  keyboardRange = next;
  rebuildROIs();
  return true;
}

function bindKeyboardControls(): void {
  const layoutSelect = document.getElementById('layoutSelect') as HTMLSelectElement;
  const rangeIds = ['rangeModeSelect', 'startOctaveSelect', 'octaveCountSelect'];
  const scaleDial = document.getElementById('keyboardScaleDial') as HTMLInputElement;
  const heightDial = document.getElementById('keyboardHeightDial') as HTMLInputElement;
  const fitButton = document.getElementById('fitKeyboardButton') as HTMLButtonElement;
  const orientationSelect = document.getElementById('orientationSelect') as HTMLSelectElement;

  layoutSelect.addEventListener('change', () => {
    layoutMode = layoutSelect.value as LayoutMode;
    keyboardRange = readKeyboardRange();
    rebuildROIs();
    applyLayoutModeToDOM();
    applyRoiEditModeToDOM();
  });

  orientationSelect.addEventListener('change', () => {
    keyboardOrientation = orientationSelect.value as KeyboardOrientation;
    keyboardFrame = { ...DEFAULT_KEYBOARD_FRAMES[keyboardOrientation] };
    keyboardRange = readKeyboardRange();
    if (layoutMode === 'keyboard') rebuildROIs();
    syncKeyboardDials();
  });

  for (const id of rangeIds) {
    document.getElementById(id)!.addEventListener('change', () => {
      keyboardRange = readKeyboardRange();
      applyLayoutModeToDOM();
      if (layoutMode === 'keyboard') rebuildROIs();
    });
  }

  // Width scales around the frame's centre; height grows upward from its bottom edge.
  scaleDial.addEventListener('input', () => {
    const w = Number(scaleDial.value) / 100;
    const centre = keyboardFrame.x + keyboardFrame.w / 2;
    keyboardFrame.w = w;
    keyboardFrame.x = clamp(centre - w / 2, 0, 1 - w);
    applyKeyboardFrame();
  });

  heightDial.addEventListener('input', () => {
    const h = Number(heightDial.value) / 100;
    const bottom = keyboardFrame.y + keyboardFrame.h;
    keyboardFrame.h = h;
    keyboardFrame.y = clamp(bottom - h, 0, 1 - h);
    applyKeyboardFrame();
  });

  fitButton.addEventListener('click', () => {
    keyboardFrame = { ...DEFAULT_KEYBOARD_FRAMES[keyboardOrientation] };
    applyKeyboardFrame();
  });

  keyboardRange = readKeyboardRange();
  applyLayoutModeToDOM();
  syncKeyboardDials();
}

function applyLayoutModeToDOM(): void {
  const isKeyboard = layoutMode === 'keyboard';
  document.getElementById('keyboardOptions')!.classList.toggle('hidden', !isKeyboard);
  document.getElementById('octaveControls')!.classList.toggle('hidden', getSelectValue('rangeModeSelect') === 'full');
}

function syncKeyboardDials(): void {
  const scale = Math.round(keyboardFrame.w * 100);
  const height = Math.round(keyboardFrame.h * 100);
  (document.getElementById('keyboardScaleDial') as HTMLInputElement).value = String(scale);
  (document.getElementById('keyboardHeightDial') as HTMLInputElement).value = String(height);
  document.getElementById('keyboardScaleValue')!.textContent = `${scale}%`;
  document.getElementById('keyboardHeightValue')!.textContent = `${height}%`;
}

function updateKeyCountLabel(count: number): void {
  const label = document.getElementById('keyCount');
  if (label) label.textContent = `${count} keys`;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

// ============================================================================
// CANVAS & RENDERING
// ============================================================================

function updateCanvasSize(): void {
  const rect = getViewRect();
  overlayCanvas.width = rect.width;
  overlayCanvas.height = rect.height;
  
  // Position overlay on top of video
  overlayCanvas.style.position = 'absolute';
  overlayCanvas.style.left = `${rect.left}px`;
  overlayCanvas.style.top = `${rect.top}px`;
  overlayCanvas.style.zIndex = '10';
  
  console.log('[Canvas] Resized to', rect.width, 'x', rect.height, 'at', rect.left, rect.top);
}

function renderLoop(): void {
  requestAnimationFrame(renderLoop);

  if (overlayCanvas.classList.contains('hidden')) return;

  const videoRect = getViewRect();
  overlayCtx.clearRect(0, 0, overlayCanvas.width, overlayCanvas.height);

  if (layoutMode === 'keyboard') {
    drawKeyboardROIs(videoRect);
    return;
  }

  // Draw all ROI boxes
  for (const roi of roiBoxes.values()) {
    const x = roi.x * videoRect.width;
    const y = roi.y * videoRect.height;
    const w = roi.w * videoRect.width;
    const h = roi.h * videoRect.height;

    const isSelected = roi.id === selectedROIId;

    // Draw box
    overlayCtx.strokeStyle = isSelected ? '#00ff00' : '#ff00ff';
    overlayCtx.lineWidth = isSelected ? 3 : 2;
    overlayCtx.strokeRect(x, y, w, h);

    // Draw label (note name + scale degree)
    overlayCtx.fillStyle = isSelected ? '#00ff00' : '#ffff00';
    overlayCtx.font = 'bold 16px monospace';
    overlayCtx.textBaseline = 'top';
    overlayCtx.fillText(`${roi.noteName}${roi.scaleDegree}`, x + 5, y + 5);

    // Draw resize handle in corner
    const handleSize = 10;
    overlayCtx.fillStyle = isSelected ? '#00ff00' : '#666666';
    overlayCtx.fillRect(x + w - handleSize, y + h - handleSize, handleSize, handleSize);
  }
}

function drawKeyboardROIs(videoRect: DOMRect): void {
  const now = performance.now();
  const keys = keyboardROIIds.map((id) => roiBoxes.get(id)!).filter(Boolean);
  const isBlackROI = (roi: ROIBox) => roi.noteName.includes('♯');
  const whites = keys.filter((k) => !isBlackROI(k));
  const sideways = keyboardOrientation === 'sideways';
  // Key thickness along the keyboard: width when horizontal, height when sideways.
  const whiteThickness = whites.length === 0 ? 0
    : sideways ? whites[0].h * videoRect.height : whites[0].w * videoRect.width;
  const showLabels = whiteThickness >= 16;

  // White keys first, black keys drawn on top.
  for (const pass of ['white', 'black'] as const) {
    for (const roi of keys) {
      const isBlack = isBlackROI(roi);
      if ((pass === 'black') !== isBlack) continue;

      const x = roi.x * videoRect.width;
      const y = roi.y * videoRect.height;
      const w = roi.w * videoRect.width;
      const h = roi.h * videoRect.height;
      const lit = now - roi.lastTriggerTime < KEY_FLASH_MS;

      overlayCtx.fillStyle = lit
        ? 'rgba(0, 255, 102, 0.55)'
        : isBlack ? 'rgba(0, 0, 0, 0.85)' : 'rgba(255, 255, 255, 0.12)';
      overlayCtx.fillRect(x, y, w, h);
      overlayCtx.strokeStyle = isBlack ? '#ff00ff' : '#ffffff';
      overlayCtx.lineWidth = 1;
      overlayCtx.strokeRect(x, y, w, h);

      if (showLabels && !isBlack) {
        overlayCtx.fillStyle = '#ffff00';
        overlayCtx.font = 'bold 12px monospace';
        overlayCtx.textBaseline = 'bottom';
        const label = roi.noteName === 'C' ? `C${roi.scaleDegree}` : roi.noteName;
        // Label the end of the key away from the black keys.
        const labelX = sideways ? x + w - overlayCtx.measureText(label).width - 6 : x + 3;
        overlayCtx.fillText(label, labelX, y + h - 3);
      }
    }
  }

  // Frame outline + resize handle (drag inside to move, corner to scale)
  if (!roiEditModeOn) return;
  const fx = keyboardFrame.x * videoRect.width;
  const fy = keyboardFrame.y * videoRect.height;
  const fw = keyboardFrame.w * videoRect.width;
  const fh = keyboardFrame.h * videoRect.height;
  const selected = isDragging;
  overlayCtx.setLineDash([6, 4]);
  overlayCtx.strokeStyle = selected ? '#00ff00' : '#ffff00';
  overlayCtx.lineWidth = 2;
  overlayCtx.strokeRect(fx, fy, fw, fh);
  overlayCtx.setLineDash([]);
  const handleSize = 14;
  overlayCtx.fillStyle = selected ? '#00ff00' : '#ffff00';
  overlayCtx.fillRect(fx + fw - handleSize, fy + fh - handleSize, handleSize, handleSize);
}

// ============================================================================
// ROI INTERACTION (DRAG / RESIZE)
// ============================================================================

function getResizeMode(roi: ROIBox, mouseX: number, mouseY: number): boolean {
  const videoRect = getViewRect();
  const x = roi.x * videoRect.width;
  const y = roi.y * videoRect.height;
  const w = roi.w * videoRect.width;
  const h = roi.h * videoRect.height;

  const threshold = Math.max(videoRect.width * 0.04, 15); // 4% of video width, min 15px
  const inBottomRightCorner =
    mouseX >= x + w - threshold &&
    mouseX <= x + w &&
    mouseY >= y + h - threshold &&
    mouseY <= y + h;

  return inBottomRightCorner;
}

function isInsideROI(roi: ROIBox, mouseX: number, mouseY: number): boolean {
  const videoRect = getViewRect();
  const x = roi.x * videoRect.width;
  const y = roi.y * videoRect.height;
  const w = roi.w * videoRect.width;
  const h = roi.h * videoRect.height;

  return mouseX >= x && mouseX <= x + w && mouseY >= y && mouseY <= y + h;
}

function handleROIMouseDown(e: MouseEvent): void {
  if (!roiEditModeOn) return;

  const videoRect = getViewRect();
  const mouseX = e.clientX - videoRect.left;
  const mouseY = e.clientY - videoRect.top;

  console.log('[Mouse] Down at', mouseX.toFixed(0), mouseY.toFixed(0));

  if (layoutMode === 'keyboard') {
    // The whole keyboard moves/scales as one piece.
    const frameAsROI = { ...keyboardFrame } as ROIBox;
    if (isInsideROI(frameAsROI, mouseX, mouseY)) {
      isDragging = true;
      dragMode = getResizeMode(frameAsROI, mouseX, mouseY) ? 'resize' : 'move';
      dragStart = { x: mouseX, y: mouseY };
    }
    return;
  }

  // Find which ROI was clicked
  for (const roi of roiBoxes.values()) {
    if (isInsideROI(roi, mouseX, mouseY)) {
      selectedROIId = roi.id;
      isDragging = true;
      dragMode = getResizeMode(roi, mouseX, mouseY) ? 'resize' : 'move';
      dragStart = { x: mouseX, y: mouseY };
      console.log(`[ROI] Selected ROI ${roi.id}, mode: ${dragMode}`);
      return;
    }
  }

  // Deselect if clicking outside
  selectedROIId = null;
  console.log('[ROI] Deselected (clicked outside)');
}

function handleROIMouseMove(e: MouseEvent): void {
  if (!isDragging) return;

  const videoRect = getViewRect();
  const mouseX = e.clientX - videoRect.left;
  const mouseY = e.clientY - videoRect.top;
  const deltaX = mouseX - dragStart.x;
  const deltaY = mouseY - dragStart.y;

  if (layoutMode === 'keyboard') {
    const f = keyboardFrame;
    if (dragMode === 'move') {
      f.x = clamp(f.x + deltaX / videoRect.width, 0, 1 - f.w);
      f.y = clamp(f.y + deltaY / videoRect.height, 0, 1 - f.h);
    } else {
      f.w = clamp(f.w + deltaX / videoRect.width, 0.1, 1 - f.x);
      f.h = clamp(f.h + deltaY / videoRect.height, 0.05, 1 - f.y);
    }
    applyKeyboardFrame();
    dragStart = { x: mouseX, y: mouseY };
    return;
  }

  if (selectedROIId === null) return;

  const roi = roiBoxes.get(selectedROIId);
  if (!roi) return;

  if (dragMode === 'move') {
    // Move the ROI
    roi.x = Math.max(0, Math.min(1 - roi.w, roi.x + deltaX / videoRect.width));
    roi.y = Math.max(0, Math.min(1 - roi.h, roi.y + deltaY / videoRect.height));
  } else {
    // Resize the ROI from bottom-right corner
    const newW = Math.max(0.05, roi.w + deltaX / videoRect.width);
    const newH = Math.max(0.05, roi.h + deltaY / videoRect.height);
    roi.w = Math.min(1 - roi.x, newW);
    roi.h = Math.min(1 - roi.y, newH);
  }

  // Update detector
  detector.updateROI(roi.id, roi.x, roi.y, roi.w, roi.h);

  dragStart = { x: mouseX, y: mouseY };
  roiChanged = true;
}

function handleROIMouseUp(e: MouseEvent): void {
  isDragging = false;
  roiChanged = false;
}

// ============================================================================
// CONTROLS & TRANSPORT
// ============================================================================

async function handleStartClick(): Promise<void> {
  const startButton = document.getElementById('startButton') as HTMLButtonElement;
  console.log('[Transport] Current state:', Transport.state);

  if (Transport.state === 'started') {
    // Full teardown: stop playback/detection and release the camera hardware
    Transport.stop();
    detector.stop();

    if (currentStream) {
      currentStream.getTracks().forEach((track) => track.stop());
      currentStream = null;
    }
    videoElement.srcObject = null;
    applyRoiEditModeToDOM();

    console.log('[Transport] Stopped, camera released');
    updateStartButtonText();
    return;
  }

  startButton.disabled = true;
  try {
    const stream = await requestCamera();
    if (!stream) {
      console.error('[Start] Camera unavailable, aborting start');
      return;
    }
    currentStream = stream;

    await new Promise<void>((resolve) => {
      videoElement.addEventListener('loadedmetadata', () => {
        console.log('[Video] Metadata loaded. Dimensions:', videoElement.videoWidth, 'x', videoElement.videoHeight);
        resolve();
      }, { once: true });
    });

    await ensureToneInitialized();

    detector.start();
    Transport.start();
    applyRoiEditModeToDOM();
    console.log('[Transport] Started, camera live');
  } finally {
    startButton.disabled = false;
    updateStartButtonText();
  }
}

function updateStartButtonText(): void {
  const startButton = document.getElementById('startButton') as HTMLButtonElement;
  if (startButton) {
    startButton.textContent = Transport.state === 'started' ? '⏸ Stop' : '▶ Start';
  }
}

function updateSettings(): void {
  const fpsDial = (document.getElementById('fpsDial') as HTMLInputElement).value;
  const thresholdDial = (document.getElementById('thresholdDial') as HTMLInputElement).value;
  const cooldownDial = (document.getElementById('cooldownDial') as HTMLInputElement).value;

  console.log('[Settings] Updated to FPS:', fpsDial, 'Threshold:', thresholdDial, 'Cooldown:', cooldownDial);
  detector.updateSettings(Number(fpsDial), Number(thresholdDial), Number(cooldownDial));
}

// ============================================================================
// STARTUP
// ============================================================================

window.addEventListener('DOMContentLoaded', initializeApp);
