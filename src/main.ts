import { Synth, PolySynth, Transport, Midi, start as toneStart, getContext } from 'tone';
import { MotionDetector, type ROIBox } from './detector.js';
import { createFlashController, type FlashController } from './flashController.js';
import { createToggle, type Toggle } from './panelToggle.js';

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

  // Initialize 8 ROI boxes in a 2x4 grid
  initializeROIBoxes();

  // Update canvas size and redraw on window resize
  window.addEventListener('resize', updateCanvasSize);
  updateCanvasSize();

  // ROI interaction listeners (no-op while roiEditModeOn is false)
  overlayCanvas.addEventListener('mousedown', handleROIMouseDown);
  document.addEventListener('mousemove', handleROIMouseMove);
  document.addEventListener('mouseup', handleROIMouseUp);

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

function applyRoiEditModeToDOM(): void {
  videoElement.classList.toggle('hidden', !roiEditModeOn);
  overlayCanvas.classList.toggle('hidden', !roiEditModeOn);
  cameraPlaceholder.classList.toggle('hidden', roiEditModeOn);
  roiToggleButton.textContent = roiEditModeOn ? 'Hide Camera' : 'Adjust ROIs';

  // getBoundingClientRect() on the video returns all zeros while it's
  // display:none, so the overlay canvas needs re-sizing once it's shown.
  updateCanvasSize();
}

// ============================================================================
// ROI INITIALIZATION & GRID LAYOUT
// ============================================================================

function initializeROIBoxes(): void {
  roiBoxes.clear();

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

      console.log(`[ROI ${roi.id}] Created: ${note.name}${note.degree} at (${x.toFixed(2)}, ${y.toFixed(2)})`);

      // Register motion callback for this ROI
      detector.onMotion(roi.id, (roiBox: ROIBox) => {
        console.log(`[Motion] ROI ${roiBox.id} (${roiBox.noteName}${roiBox.scaleDegree}) detected motion!`);
        if (Transport.state === 'started') {
          const freq = Midi(roiBox.midiNote).toFrequency();
          console.log(`[Audio] Playing ${roiBox.noteName}${roiBox.scaleDegree} (MIDI ${roiBox.midiNote}, ${freq.toFixed(1)} Hz)`);
          synth.triggerAttackRelease(freq, '8n');
          logoFlash.trigger();
        }
      });

      roiIndex++;
    }
  }

  console.log(`[ROI] Initialized ${roiIndex} boxes`);
}

// ============================================================================
// CANVAS & RENDERING
// ============================================================================

function updateCanvasSize(): void {
  const rect = videoElement.getBoundingClientRect();
  overlayCanvas.width = rect.width;
  overlayCanvas.height = rect.height;
  
  // Position overlay on top of video
  overlayCanvas.style.position = 'absolute';
  overlayCanvas.style.left = `${rect.left}px`;
  overlayCanvas.style.top = `${rect.top}px`;
  overlayCanvas.style.zIndex = '10';
  overlayCanvas.style.cursor = 'crosshair';
  
  console.log('[Canvas] Resized to', rect.width, 'x', rect.height, 'at', rect.left, rect.top);
}

function renderLoop(): void {
  requestAnimationFrame(renderLoop);

  if (!roiEditModeOn) return;

  const videoRect = videoElement.getBoundingClientRect();
  overlayCtx.clearRect(0, 0, overlayCanvas.width, overlayCanvas.height);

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

// ============================================================================
// ROI INTERACTION (DRAG / RESIZE)
// ============================================================================

function getResizeMode(roi: ROIBox, mouseX: number, mouseY: number): boolean {
  const videoRect = videoElement.getBoundingClientRect();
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
  const videoRect = videoElement.getBoundingClientRect();
  const x = roi.x * videoRect.width;
  const y = roi.y * videoRect.height;
  const w = roi.w * videoRect.width;
  const h = roi.h * videoRect.height;

  return mouseX >= x && mouseX <= x + w && mouseY >= y && mouseY <= y + h;
}

function handleROIMouseDown(e: MouseEvent): void {
  if (!roiEditModeOn) return;

  const videoRect = videoElement.getBoundingClientRect();
  const mouseX = e.clientX - videoRect.left;
  const mouseY = e.clientY - videoRect.top;

  console.log('[Mouse] Down at', mouseX.toFixed(0), mouseY.toFixed(0));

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
  if (!isDragging || selectedROIId === null) return;

  const videoRect = videoElement.getBoundingClientRect();
  const mouseX = e.clientX - videoRect.left;
  const mouseY = e.clientY - videoRect.top;
  const deltaX = mouseX - dragStart.x;
  const deltaY = mouseY - dragStart.y;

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
