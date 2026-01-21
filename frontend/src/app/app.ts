import { CommonModule } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import {
  AfterViewInit,
  ChangeDetectorRef,
  Component,
  ElementRef,
  HostListener,
  OnDestroy,
  ViewChild,
  inject,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { DomSanitizer, SafeResourceUrl } from '@angular/platform-browser';
import {
  GlobalWorkerOptions,
  Util,
  getDocument,
  type PDFDocumentProxy,
  type PDFPageProxy,
} from 'pdfjs-dist';

const SAMPLE_URL =
  '/uploads/Subscription%20Agreement%20-%20US%20Subcription%20ANALYSIS%20-%20English.pdf';
const DEFAULT_FORM_URL = '/formio/form.json';
const PDF_WORKER_URL = 'https://unpkg.com/pdfjs-dist@3.11.174/build/pdf.worker.min.js';

const LAYOUT_TYPES = new Set([
  'container',
  'columns',
  'fieldset',
  'tabs',
  'panel',
  'well',
  'content',
  'htmlelement',
  'button',
]);

GlobalWorkerOptions.workerSrc = PDF_WORKER_URL;

interface PdfObject {
  id: string;
  page: number;
  text: string;
  bbox: { x: number; y: number; width: number; height: number };
  fieldType: string;
}

interface FormField {
  key: string;
  label: string;
  path: string;
  type: string;
  tab: string;
  selectId: string;
  optionValue?: string;
}

interface Mapping {
  pdfLabel?: string;
  formLabel?: string;
  path: string;
  resolvedPath?: string;
  fieldKey?: string;
  tab?: string;
  optionValue?: string;
  gridPath?: string;
}

interface FlattenResult {
  map: Record<string, unknown>;
}

type SectionMode = 'repeat' | 'hide' | 'section' | 'spacer';
type CaptureKind = 'repeat' | 'hide' | 'section' | 'spacer' | 'manual' | 'header' | 'footer' | 'fullpage';

interface SandboxSection {
  id: string;
  name: string;
  page: number;
  bbox: { x: number; y: number; width: number; height: number };
  mode: SectionMode;
  apply: boolean;
  repeatPath?: string;
  blockHeight?: number;
  repeatCount?: number;
}

interface Suggestion {
  id: string;
  page: number;
  bbox: { x: number; y: number; width: number; height: number };
  kind: 'line' | 'checkbox' | 'cell';
}

interface SubmissionPreset {
  id: string;
  label: string;
  url: string;
}

interface FormPreset {
  id: string;
  label: string;
  formUrl: string;
  submissions: SubmissionPreset[];
}

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './app.html',
  styleUrl: './app.css',
})
export class App implements AfterViewInit, OnDestroy {
  private readonly http = inject(HttpClient);
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly sanitizer = inject(DomSanitizer);
  readonly sampleUrl = SAMPLE_URL;

  @ViewChild('pdfCanvas', { static: true }) pdfCanvasRef!: ElementRef<HTMLCanvasElement>;
  @ViewChild('overlay', { static: true }) overlayRef!: ElementRef<HTMLDivElement>;
  @ViewChild('canvasShell', { static: true }) canvasShellRef!: ElementRef<HTMLDivElement>;

  pdf: PDFDocumentProxy | null = null;
  pdfUrl: string | null = null;
  scale = 1;
  zoom = 1.25;
  baseScale: number | null = null;
  pageNumber = 1;
  items: PdfObject[] = [];
  selectedId: string | null = null;
  overlayCursor: 'default' | 'pointer' = 'default';
  values: Record<string, unknown> = {};
  formFields: FormField[] = [];
  formTabs: string[] = ['All'];
  selectedTab = 'All';
  selectedFormKey: string | null = null;
  mappings: Record<string, Mapping> = {};
  gridOptions: { path: string; label: string }[] = [];
  submission: unknown = null;
  submissionMap: Record<string, unknown> = {};
  pageSizes: Record<number, { width: number; height: number }> = {};
  manualMode = false;
  manualAvailable = false;
  dragStart: { x: number; y: number } | null = null;
  dragRect: { left: number; top: number; width: number; height: number } | null = null;
  sandboxSections: SandboxSection[] = [];
  suggestions: Suggestion[] = [];
  captureMode: CaptureKind | null = null;
  headerRegions: Record<number, number> = {};
  footerRegions: Record<number, number> = {};
  fullPagePages: Set<number> = new Set();
  copyWholeAll = false;
  defaultHeaderHeight: number | null = null;
  defaultFooterHeight: number | null = null;
  tabDropdownOpen = false;
  fieldDropdownOpen = false;
  pageDropdownOpen = false;
  formDropdownOpen = false;
  submissionDropdownOpen = false;
  newPdfUrl: string | null = null;
  newPdfSafeUrl: SafeResourceUrl | null = null;
  toastMessage: string | null = null;
  toastType: 'info' | 'error' | 'success' = 'info';
  private toastTimeout: number | null = null;
  resizeMode: 'header' | 'footer' | null = null;
  resizeStartY = 0;
  resizeStartHeight = 0;
  sectionCaptureArmed = false;
  mappingOpen = true;
  layoutOpen = true;
  sectionDragId: string | null = null;
  sectionDragType: 'move' | 'resize-top' | 'resize-bottom' | null = null;
  sectionDragStartY = 0;
  sectionDragStartBox: { y: number; height: number } | null = null;
  formOptions: FormPreset[] = [
    {
      id: 'msig-europe-v1',
      label: 'MSIG Europe v1',
      formUrl: DEFAULT_FORM_URL,
      submissions: [
        { id: 'submission-a', label: 'Submission A', url: '/formio/submission.json' },
        { id: 'submission-b', label: 'Submission B', url: '/formio/submission.json' },
      ],
    },
    {
      id: 'global-fund-v2',
      label: 'Global Fund v2',
      formUrl: DEFAULT_FORM_URL,
      submissions: [
        { id: 'submission-c', label: 'Submission C', url: '/formio/submission.json' },
      ],
    },
    {
      id: 'meshid-demo',
      label: 'Mesh ID demo',
      formUrl: DEFAULT_FORM_URL,
      submissions: [
        { id: 'submission-demo', label: 'Submission demo', url: '/formio/submission.json' },
      ],
    },
  ];
  submissionOptions: SubmissionPreset[] = [];
  selectedForm: FormPreset | null = null;
  selectedSubmission: SubmissionPreset | null = null;

  get selectedFormLabel(): string {
    return this.selectedForm?.label || 'Select form';
  }

  get selectedSubmissionLabel(): string {
    return this.selectedSubmission?.label || 'Select submission';
  }

  get currentSections(): SandboxSection[] {
    return this.sandboxSections.filter((s) => s.page === this.pageNumber);
  }

  get currentSuggestions(): Suggestion[] {
    return this.suggestions.filter((s) => s.page === this.pageNumber);
  }

  get headerRegion(): { page: number; height: number } | null {
    const h = this.headerRegions[this.pageNumber] ?? this.defaultHeaderHeight;
    return h ? { page: this.pageNumber, height: h } : null;
  }

  get footerRegion(): { page: number; height: number } | null {
    const f = this.footerRegions[this.pageNumber] ?? this.defaultFooterHeight;
    return f ? { page: this.pageNumber, height: f } : null;
  }

  get fullPageSelected(): boolean {
    return this.copyWholeAll || this.fullPagePages.has(this.pageNumber);
  }

  private headerHeightForPage(page: number): number {
    return this.headerRegions[page] ?? this.defaultHeaderHeight ?? 0;
  }

  private footerHeightForPage(page: number): number {
    return this.footerRegions[page] ?? this.defaultFooterHeight ?? 0;
  }

  private sectionNeighbors(
    page: number,
    excludeId: string,
    top: number,
    height: number
  ): { prevBottom: number; nextTop: number; maxBottom: number; minTop: number } {
    const headerH = this.headerHeightForPage(page);
    const footerH = this.footerHeightForPage(page);
    const pageHeight = this.pageSizes[page]?.height || this.canvasHeight / this.scale || 1200;
    const minTop = headerH;
    const maxBottom = pageHeight - footerH;
    const others = this.sandboxSections.filter((s) => s.page === page && s.id !== excludeId);
    const below = others.filter((o) => o.bbox.y >= top).map((o) => o.bbox.y);
    const above = others.filter((o) => o.bbox.y + o.bbox.height <= top + height).map((o) => o.bbox.y + o.bbox.height);
    const prevBottom = above.length ? Math.max(headerH, ...above) : headerH;
    const nextTop = below.length ? Math.min(maxBottom, ...below) : maxBottom;
    return { prevBottom, nextTop, maxBottom, minTop };
  }

  get selectedFieldLabel(): string {
    if (!this.selectedFormKey) return 'Select field';
    const match = this.filteredFields.find((f) => f.selectId === this.selectedFormKey);
    return (match && (match.label || match.key)) || this.selectedFormKey || 'Select field';
  }

  canvasWidth = 0;
  canvasHeight = 0;

  private ctx: CanvasRenderingContext2D | null = null;
  private resizeObserver?: ResizeObserver;
  private rerenderHandle: number | null = null;
  private readonly storageKey = 'layoutState_v1';

  ngAfterViewInit(): void {
    this.ctx = this.pdfCanvasRef.nativeElement.getContext('2d');
    this.resizeObserver = new ResizeObserver(() => {
      this.baseScale = null;
      void this.renderPage();
    });
    this.resizeObserver.observe(this.canvasShellRef.nativeElement);
    this.initializeFormSelections();
    this.loadLayoutState();
    this.loadPdf(SAMPLE_URL);
    this.scheduleRerender();
  }

  ngOnDestroy(): void {
    this.resizeObserver?.disconnect();
    if (this.rerenderHandle !== null) cancelAnimationFrame(this.rerenderHandle);
  }

  get pageLabel(): string {
    return `${this.pageNumber} / ${this.pdf ? this.pdf.numPages : 1}`;
  }

  get pageOptions(): number[] {
    if (!this.pdf) return [1];
    return Array.from({ length: this.pdf.numPages }, (_, i) => i + 1);
  }

  get zoomLabel(): string {
    return `${Math.round(this.zoom * 100)}%`;
  }

  get filteredFields(): FormField[] {
    if (this.selectedTab && this.selectedTab !== 'All') {
      return this.formFields.filter((f) => f.tab === this.selectedTab);
    }
    return this.formFields;
  }

  get mappingEntries(): [string, Mapping][] {
    return Object.entries(this.mappings);
  }

  get optionMappedBoxes(): { left: number; top: number; width: number; height: number }[] {
    return Object.entries(this.mappings)
      .map(([pdfId, mapping]) => {
        if (!mapping.optionValue) return null;
        const obj = this.items.find((item) => item.id === pdfId);
        if (!obj || obj.page !== this.pageNumber) return null;
        return {
          left: obj.bbox.x * this.scale,
          top: obj.bbox.y * this.scale,
          width: obj.bbox.width * this.scale,
          height: obj.bbox.height * this.scale,
        };
      })
      .filter(Boolean) as { left: number; top: number; width: number; height: number }[];
  }

  get overlayLabels():
    | {
        id: string;
        text: string;
        left: number;
        top: number;
        maxWidth: number;
        kind?: 'option';
      }[] {
    return Object.entries(this.mappings)
      .map(([pdfId, mapping]) => {
        const obj = this.items.find((item) => item.id === pdfId);
        if (!obj || obj.page !== this.pageNumber) return null;
        const label = this.overlayLabelText(mapping);
        if (!label) return null;
        const left = obj.bbox.x * this.scale;
        const top = obj.bbox.y * this.scale;
        const width = obj.bbox.width * this.scale;
        const height = obj.bbox.height * this.scale;
        return {
          id: pdfId,
          text: label,
          left: left + 6,
          top: top + Math.max(height / 2 - 10, 2),
          maxWidth: Math.max(width - 12, 40),
          kind: mapping.optionValue ? 'option' : undefined,
        };
      })
      .filter(Boolean) as {
      id: string;
      text: string;
      left: number;
      top: number;
      maxWidth: number;
      kind?: 'option';
    }[];
  }

  get mappingBoxes():
    | {
        id: string;
        text: string;
        left: number;
        top: number;
        width: number;
        height: number;
        maxWidth: number;
        labelWidth: number;
        labelHeight: number;
        kind?: 'option';
      }[] {
    return Object.entries(this.mappings)
      .map(([pdfId, mapping]) => {
        const obj = this.items.find((item) => item.id === pdfId);
        if (!obj || obj.page !== this.pageNumber) return null;
        const label = this.overlayLabelText(mapping);
        if (!label) return null;
        const isOption = !!mapping.optionValue;
        const maxWidth = Math.max(obj.bbox.width * this.scale - 28, 40);
        const labelWidth = this.estimateLabelWidth(label, maxWidth, isOption);
        const labelHeight = isOption ? 20 : 24;
        return {
          id: pdfId,
          text: label,
          left: obj.bbox.x * this.scale,
          top: obj.bbox.y * this.scale,
          width: obj.bbox.width * this.scale,
          height: obj.bbox.height * this.scale,
          maxWidth,
          labelWidth,
          labelHeight,
          kind: isOption ? 'option' : undefined,
        };
      })
      .filter(Boolean) as {
      id: string;
      text: string;
      left: number;
      top: number;
      width: number;
      height: number;
      maxWidth: number;
      labelWidth: number;
      labelHeight: number;
      kind?: 'option';
    }[];
  }

  private estimateLabelWidth(text: string, maxWidth: number, isOption: boolean): number {
    const minWidth = 40;
    const charWidth = isOption ? 6 : 7;
    const padding = isOption ? 16 : 18;
    return Math.min(maxWidth, Math.max(minWidth, text.length * charWidth + padding));
  }

  private overlayLabelText(mapping: Mapping): string | null {
    if (mapping.optionValue) {
      const opt = String(mapping.optionValue || '').trim();
      if (!opt) return null;
      return opt.length > 10 ? `${opt.slice(0, 9)}...` : opt;
    }
    const label = (mapping.formLabel || mapping.path || '').trim();
    if (!label) return null;
    return label.length > 32 ? `${label.slice(0, 31)}...` : label;
  }

  get selectionBox():
    | { left: number; top: number; width: number; height: number; page: number }
    | null {
    if (!this.selectedId) return null;
    const obj = this.items.find((item) => item.id === this.selectedId);
    if (!obj || obj.page !== this.pageNumber) return null;
    return {
      left: obj.bbox.x * this.scale,
      top: obj.bbox.y * this.scale,
      width: obj.bbox.width * this.scale,
      height: obj.bbox.height * this.scale,
      page: obj.page,
    };
  }

  @HostListener('window:keydown', ['$event'])
  onKeyDown(event: KeyboardEvent): void {
    if (event.key === 'ArrowRight') this.nextPage();
    if (event.key === 'ArrowLeft') this.prevPage();
    if (event.key === '+') this.zoomIn();
    if (event.key === '-') this.zoomOut();
  }

  @HostListener('window:resize')
  onResize(): void {
    this.baseScale = null;
    this.renderPage();
  }

  @HostListener('document:click', ['$event'])
  onDocumentClick(event: MouseEvent): void {
    const target = event.target as HTMLElement | null;
    if (!target) return;
    const closest = target.closest('.custom-select');
    if (!closest) {
      this.tabDropdownOpen = false;
      this.fieldDropdownOpen = false;
      this.pageDropdownOpen = false;
      this.formDropdownOpen = false;
      this.submissionDropdownOpen = false;
    }
  }

  @HostListener('document:mousemove', ['$event'])
  onDocumentMouseMove(event: MouseEvent): void {
    if (this.resizeMode) {
      const deltaY = event.clientY - this.resizeStartY;
      const minH = 20 / this.scale;
      const maxH = this.canvasHeight / this.scale - minH;
      if (this.resizeMode === 'header' && this.headerRegion) {
        const next = Math.min(Math.max(this.resizeStartHeight + deltaY / this.scale, minH), maxH);
        this.defaultHeaderHeight = next;
        this.headerRegions[this.pageNumber] = next;
      }
      if (this.resizeMode === 'footer' && this.footerRegion) {
        const next = Math.min(Math.max(this.resizeStartHeight - deltaY / this.scale, minH), maxH);
        this.defaultFooterHeight = next;
        this.footerRegions[this.pageNumber] = next;
      }
    } else if (this.sectionDragId && this.sectionDragStartBox) {
      const deltaY = event.clientY - this.sectionDragStartY;
      const secIndex = this.sandboxSections.findIndex((s) => s.id === this.sectionDragId);
      if (secIndex === -1) return;
      const current = this.sandboxSections[secIndex];
      const start = this.sectionDragStartBox;
      const minH = 16 / this.scale;
      const pageHeight = this.pageSizes[current.page]?.height || this.canvasHeight / this.scale || 1200;
      let newY = start.y;
      let newH = start.height;
      if (this.sectionDragType === 'move') {
        newY = start.y + deltaY / this.scale;
        const { prevBottom, nextTop, maxBottom } = this.sectionNeighbors(
          current.page,
          current.id,
          newY,
          start.height
        );
        const maxY = Math.min(nextTop - start.height, maxBottom - start.height);
        newY = Math.min(Math.max(newY, prevBottom), maxY);
      } else if (this.sectionDragType === 'resize-top') {
        const proposedY = start.y + deltaY / this.scale;
        const { prevBottom, nextTop } = this.sectionNeighbors(
          current.page,
          current.id,
          proposedY,
          start.height
        );
        const clampY = Math.min(Math.max(proposedY, prevBottom), start.y + start.height - minH);
        newY = clampY;
        newH = start.height - (clampY - start.y);
        const belowLimit = nextTop - minH;
        if (newY + newH > belowLimit) {
          newH = belowLimit - newY;
        }
      } else if (this.sectionDragType === 'resize-bottom') {
        const proposedH = start.height + deltaY / this.scale;
        const { nextTop, maxBottom } = this.sectionNeighbors(
          current.page,
          current.id,
          start.y,
          proposedH
        );
        const limit = Math.min(nextTop, maxBottom);
        newH = Math.min(Math.max(proposedH, minH), limit - start.y);
      }
      const updated = { ...current, bbox: { ...current.bbox, y: newY, height: newH } };
      const nextSections = [...this.sandboxSections];
      nextSections[secIndex] = updated;
      this.sandboxSections = nextSections;
      this.cdr.detectChanges();
    }
  }

  @HostListener('document:mouseup')
  onDocumentMouseUp(): void {
    this.resizeMode = null;
    this.sectionDragId = null;
    this.sectionDragType = null;
    this.sectionDragStartBox = null;
    this.saveLayoutState();
  }

  async loadPdf(url: string): Promise<void> {
    this.items = [];
    this.selectedId = null;
    this.baseScale = null;
    this.zoom = 1.25;
    this.manualMode = false;
    this.manualAvailable = false;
    this.sandboxSections = [];
    this.suggestions = [];
    this.mappings = {};
    this.headerRegions = {};
    this.footerRegions = {};
    this.defaultHeaderHeight = null;
    this.defaultFooterHeight = null;
    this.fullPagePages = new Set<number>();
    this.copyWholeAll = false;
    try {
      const task = getDocument(url);
      const pdf = await task.promise;
      this.pdf = pdf;
      this.pdfUrl = url;
      this.pageNumber = 1;
      await this.renderPage();
      await this.collectObjects();
      this.manualAvailable = (this.items?.length || 0) === 0;
      if (!this.manualAvailable) {
        this.manualMode = false;
      }
      this.scheduleRerender();
      this.cdr.detectChanges();
    } catch (err) {
      console.error(err);
      this.showToast('Could not load PDF. Check the file and try again.', 'error');
    }
  }

  loadSample(): void {
    this.loadPdf(this.sampleUrl);
  }

  private async collectObjects(): Promise<void> {
    if (!this.pdf) return;
    const objects: PdfObject[] = [];
    for (let pageNum = 1; pageNum <= this.pdf.numPages; pageNum += 1) {
      const page = await this.pdf.getPage(pageNum);
      const viewport = page.getViewport({ scale: 1 });
      this.pageSizes[pageNum] = { width: viewport.width, height: viewport.height };
      const annotations = await page.getAnnotations({ intent: 'display' });
      annotations
        .filter((a) => a.subtype === 'Widget')
        .forEach((ann: any, idx: number) => {
          if (!ann.rect) return;
          const rect = Util.normalizeRect(ann.rect);
          const [vx1, vy1, vx2, vy2] = viewport.convertToViewportRectangle(rect);
          const x = Math.min(vx1, vx2);
          const y = Math.min(vy1, vy2);
          const width = Math.abs(vx2 - vx1);
          const height = Math.abs(vy2 - vy1);
          const label =
            ann.alternativeText ||
            ann.fieldName ||
            ann.fullName ||
            ann.title ||
            '(unnamed field)';
          const type = ann.fieldType || (ann.checkbox || ann.button ? 'button' : 'text');
          const id = `${pageNum}-${idx}-${ann.fieldName || ann.fullName || ann.id || 'f'}`;
          if (ann.fieldValue && !this.values[id]) this.values[id] = ann.fieldValue;
          objects.push({ id, page: pageNum, text: label, bbox: { x, y, width, height }, fieldType: type });
        });
    }
    this.items = objects;
  }

  private computeBaseScale(page: PDFPageProxy): number {
    const shell = this.canvasShellRef.nativeElement;
    const viewport = page.getViewport({ scale: 1 });
    const shellRect = shell.getBoundingClientRect();
    const usableWidth = shell.clientWidth || shellRect.width || viewport.width;
    const usableHeight = shell.clientHeight || shellRect.height || viewport.height;
    const maxW = usableWidth - 24;
    const maxH = usableHeight - 24;
    const fitW = maxW / viewport.width;
    const fitH = maxH / viewport.height;
    const fit = Math.min(fitW, fitH);
    return Number.isFinite(fit) && fit > 0 ? Math.min(fit, 2.5) : 1;
  }

  private async renderPage(): Promise<void> {
    if (!this.pdf || !this.ctx) return;
    const page = await this.pdf.getPage(this.pageNumber);
    if (!this.baseScale) {
      this.baseScale = this.computeBaseScale(page);
    }
    this.scale = this.baseScale * this.zoom;
    const viewport = page.getViewport({ scale: this.scale });

    const canvas = this.pdfCanvasRef.nativeElement;
    canvas.width = viewport.width;
    canvas.height = viewport.height;
    canvas.style.width = `${viewport.width}px`;
    canvas.style.height = `${viewport.height}px`;

    this.ctx.setTransform(1, 0, 0, 1, 0, 0);
    this.ctx.clearRect(0, 0, viewport.width, viewport.height);
    this.ctx.fillStyle = '#ffffff';
    this.ctx.fillRect(0, 0, viewport.width, viewport.height);

    await page.render({ canvasContext: this.ctx, viewport }).promise;

    this.canvasWidth = viewport.width;
    this.canvasHeight = viewport.height;
    this.cdr.detectChanges();
  }

  private scheduleRerender(): void {
    if (this.rerenderHandle !== null) cancelAnimationFrame(this.rerenderHandle);
    this.rerenderHandle = requestAnimationFrame(() => {
      this.baseScale = null;
      void this.renderPage();
    });
  }

  async prevPage(): Promise<void> {
    if (!this.pdf) return;
    this.pageNumber = Math.max(1, this.pageNumber - 1);
    this.baseScale = null;
    await this.renderPage();
  }

  async nextPage(): Promise<void> {
    if (!this.pdf) return;
    this.pageNumber = Math.min(this.pdf.numPages, this.pageNumber + 1);
    this.baseScale = null;
    await this.renderPage();
  }

  async goToPage(page: number): Promise<void> {
    if (!this.pdf) return;
    const target = Math.max(1, Math.min(this.pdf.numPages, Math.floor(page)));
    if (target === this.pageNumber) return;
    this.pageNumber = target;
    this.baseScale = null;
    await this.renderPage();
  }

  async zoomIn(): Promise<void> {
    this.zoom = Math.min(Math.round((this.zoom + 0.25) * 100) / 100, 3);
    await this.renderPage();
  }

  async zoomOut(): Promise<void> {
    this.zoom = Math.max(0.5, Math.round((this.zoom - 0.25) * 100) / 100);
    await this.renderPage();
  }

  async selectObject(id: string): Promise<void> {
    this.selectedId = id;
    const obj = this.items.find((item) => item.id === id);
    if (obj && obj.page !== this.pageNumber) {
      this.pageNumber = obj.page;
      await this.renderPage();
    }
  }

  async handleUpload(file: File | null | undefined): Promise<void> {
    if (!file) return;
    const formData = new FormData();
    formData.append('file', file);
    try {
      const res = await this.http
        .post<{ url: string }>(
          '/api/upload',
          formData,
          { responseType: 'json' }
        )
        .toPromise();
      if (res?.url) {
        await this.loadPdf(res.url);
      }
    } catch (err) {
      console.error(err);
      this.showToast('Upload failed. Please try again.', 'error');
    }
  }

  onFileChange(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input?.files?.[0];
    void this.handleUpload(file);
    if (input) input.value = '';
  }

  private async loadFormDefinition(url: string): Promise<void> {
    try {
      const formJson = await this.http.get<any>(url).toPromise();
      if (formJson?.components) {
        this.formFields = this.flattenForm(formJson.components, [], 'All');
        const tabs = new Set(this.formFields.map((f) => f.tab || 'All').filter(Boolean));
        const tabList = Array.from(tabs).filter((t) => t && t !== 'All');
        this.formTabs = ['All', ...tabList];
        this.selectedTab = this.formTabs[0] || 'All';
        this.selectedFormKey =
          this.formFields.find((f) => f.tab === this.selectedTab)?.path || this.formFields[0]?.path || null;
        this.gridOptions = Array.from(
          new Map(
            this.formFields
              .filter((f) => (f.type === 'datagrid' || f.type === 'editgrid') && f.path)
              .map((f) => [f.path as string, { path: f.path as string, label: f.label || f.key }])
          ).values()
        );
        this.cdr.detectChanges();
      }
    } catch (err) {
      console.warn('Failed to load form definition', err);
    }
  }

  private async loadSubmission(url: string): Promise<void> {
    try {
      const submissionJson = await this.http.get<any>(url).toPromise();
      if (submissionJson) {
        this.submission = submissionJson.data || submissionJson;
        const map = this.flattenSubmission(this.submission);
        this.submissionMap = map;
      }
    } catch (err) {
      console.warn('Failed to load submission', err);
    }
    this.cdr.detectChanges();
  }

  private initializeFormSelections(): void {
    const [firstForm] = this.formOptions;
    if (!firstForm) return;
    this.selectedForm = firstForm;
    this.submissionOptions = firstForm.submissions;
    this.selectedSubmission = this.submissionOptions[0] || null;
    this.formDropdownOpen = false;
    this.submissionDropdownOpen = false;
    void this.loadFormDefinition(firstForm.formUrl);
    if (this.selectedSubmission) {
      void this.loadSubmission(this.selectedSubmission.url);
    }
  }

  setTab(tab: string): void {
    this.selectedTab = tab;
    const first = this.filteredFields[0];
    this.selectedFormKey = first ? first.path || first.key : null;
    this.tabDropdownOpen = false;
  }

  onFieldChange(value: string): void {
    this.selectedFormKey = value;
    this.fieldDropdownOpen = false;
  }

  selectField(value: string): void {
    this.onFieldChange(value);
    this.fieldDropdownOpen = false;
  }

  toggleTabDropdown(): void {
    this.tabDropdownOpen = !this.tabDropdownOpen;
    if (this.tabDropdownOpen) this.fieldDropdownOpen = false;
  }

  toggleFieldDropdown(): void {
    this.fieldDropdownOpen = !this.fieldDropdownOpen;
    if (this.fieldDropdownOpen) this.tabDropdownOpen = false;
  }

  toggleFormDropdown(): void {
    this.formDropdownOpen = !this.formDropdownOpen;
    if (this.formDropdownOpen) {
      this.submissionDropdownOpen = false;
      this.tabDropdownOpen = false;
      this.fieldDropdownOpen = false;
      this.pageDropdownOpen = false;
    }
  }

  toggleSubmissionDropdown(): void {
    this.submissionDropdownOpen = !this.submissionDropdownOpen;
    if (this.submissionDropdownOpen) {
      this.formDropdownOpen = false;
      this.tabDropdownOpen = false;
      this.fieldDropdownOpen = false;
      this.pageDropdownOpen = false;
    }
  }

  selectForm(value: FormPreset): void {
    this.selectedForm = value;
    this.submissionOptions = value.submissions;
    this.selectedSubmission = this.submissionOptions[0] || null;
    this.formDropdownOpen = false;
    void this.loadFormDefinition(value.formUrl);
    if (this.selectedSubmission) {
      void this.loadSubmission(this.selectedSubmission.url);
    }
  }

  selectSubmission(value: SubmissionPreset): void {
    this.selectedSubmission = value;
    this.submissionDropdownOpen = false;
    void this.loadSubmission(value.url);
  }

  togglePageDropdown(): void {
    this.pageDropdownOpen = !this.pageDropdownOpen;
    if (this.pageDropdownOpen) {
      this.tabDropdownOpen = false;
      this.fieldDropdownOpen = false;
    }
  }

  async onPageSelect(page: number): Promise<void> {
    await this.goToPage(page);
    this.pageDropdownOpen = false;
  }

  onCanvasClick(event: MouseEvent): void {
    if (!this.pdf || this.dragStart || this.captureMode) return;
    const rect = this.pdfCanvasRef.nativeElement.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;
    const hit = this.items.find((obj) => {
      if (obj.page !== this.pageNumber) return false;
      const left = obj.bbox.x * this.scale;
      const top = obj.bbox.y * this.scale;
      const right = left + obj.bbox.width * this.scale;
      const bottom = top + obj.bbox.height * this.scale;
      return x >= left && x <= right && y >= top && y <= bottom;
    });
    if (hit) {
      this.selectObject(hit.id);
    } else {
      this.selectedId = null;
    }
  }

  onOverlayClick(event: MouseEvent): void {
    const rect = this.pdfCanvasRef.nativeElement.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;
    const mappingId = this.findMappingRemoveHit(x, y);
    if (mappingId) {
      this.removeMapping(mappingId);
      return;
    }
    const suggestion = this.findSuggestionHit(x, y);
    if (suggestion) {
      this.acceptSuggestion(suggestion);
      return;
    }
    this.onCanvasClick(event);
  }

  onOverlayMouseMove(event: MouseEvent): void {
    const rect = this.pdfCanvasRef.nativeElement.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;
    const mappingHover = !!this.findMappingRemoveHit(x, y);
    const suggestionHover = !!this.findSuggestionHit(x, y);
    const itemHover = !!this.findItemHit(x, y);
    this.overlayCursor = mappingHover || suggestionHover || itemHover ? 'pointer' : 'default';
  }

  private findMappingRemoveHit(x: number, y: number): string | null {
    const removeSize = 18;
    for (const box of this.mappingBoxes) {
      const labelLeft = box.left + 6;
      const labelTop = box.top + 6;
      const removeLeft = labelLeft + box.labelWidth - removeSize - 4;
      const removeTop = labelTop + 4;
      if (
        x >= removeLeft &&
        x <= removeLeft + removeSize &&
        y >= removeTop &&
        y <= removeTop + removeSize
      ) {
        return box.id;
      }
    }
    return null;
  }

  private findSuggestionHit(x: number, y: number): Suggestion | null {
    for (const suggestion of this.currentSuggestions) {
      const left = suggestion.bbox.x * this.scale;
      const top = suggestion.bbox.y * this.scale;
      const right = left + suggestion.bbox.width * this.scale;
      const bottom = top + suggestion.bbox.height * this.scale;
      const padY = suggestion.kind === 'line' ? 14 : 6;
      const padX = suggestion.kind === 'line' ? 4 : 6;
      if (x >= left && x <= right && y >= top && y <= bottom) {
        return suggestion;
      }
      if (
        x >= left - padX &&
        x <= right + padX &&
        y >= top - padY &&
        y <= bottom + padY
      ) {
        return suggestion;
      }
    }
    return null;
  }

  private findItemHit(x: number, y: number): PdfObject | null {
    const hit = this.items.find((obj) => {
      if (obj.page !== this.pageNumber) return false;
      const left = obj.bbox.x * this.scale;
      const top = obj.bbox.y * this.scale;
      const right = left + obj.bbox.width * this.scale;
      const bottom = top + obj.bbox.height * this.scale;
      return x >= left && x <= right && y >= top && y <= bottom;
    });
    return hit || null;
  }

  private acceptSuggestion(suggestion: Suggestion): void {
    const id = `manual-${Date.now()}`;
    const kind = suggestion.kind;
    const labelHeight = kind === 'line' ? 24 : 20;
    const lift = kind === 'line' ? labelHeight + 6 : 0;
    const newBox = {
      x: suggestion.bbox.x,
      y: Math.max(0, suggestion.bbox.y - lift),
      width: suggestion.bbox.width,
      height: suggestion.bbox.height + lift,
    };
    this.items = [
      ...this.items,
      {
        id,
        page: suggestion.page,
        text:
          kind === 'checkbox'
            ? 'Detected checkbox'
            : kind === 'cell'
              ? 'Detected cell'
              : 'Detected line',
        bbox: newBox,
        fieldType: kind === 'checkbox' ? 'checkbox' : 'text',
      },
    ];
    this.selectedId = id;
    this.suggestions = this.suggestions.filter((s) => s.id !== suggestion.id);
    this.cdr.detectChanges();
  }

  mapSelected(): void {
    if (!this.selectedId) {
      this.showToast('Select a PDF field first.', 'info');
      return;
    }
    const formField =
      this.formFields.find((f) => f.selectId === this.selectedFormKey) ||
      this.formFields.find((f) => f.path === this.selectedFormKey);
    if (!formField) {
      this.showToast('Select a form field.', 'info');
      return;
    }
    const pdfField = this.items.find((i) => i.id === this.selectedId);
    const resolvedPath = formField?.path || formField?.key || this.selectedFormKey || '';
    const resolvedVal = this.getSubmissionValue(resolvedPath, formField?.key);
    this.mappings[this.selectedId] = {
      pdfLabel: pdfField?.text || pdfField?.id,
      formLabel: formField.label || formField.key,
      path: formField.path || formField.key,
      resolvedPath,
      fieldKey: formField.key,
      tab: formField.tab || 'All',
      optionValue: formField.optionValue,
      gridPath: formField.type === 'datagrid' || formField.type === 'editgrid' ? formField.path : undefined,
    };
    console.info('Mapped', {
      pdfId: this.selectedId,
      pdfLabel: pdfField?.text || pdfField?.id,
      formPath: formField.path || formField.key,
      resolvedPath,
      sampleValue: resolvedVal,
    });
    this.saveLayoutState();
  }

  removeMapping(id: string): void {
    delete this.mappings[id];
    this.saveLayoutState();
  }

  onMappingRemove(id: string, event: MouseEvent): void {
    event.stopPropagation();
    console.info('Mapping remove click', { id });
    this.removeMapping(id);
  }

  removeSection(id: string): void {
    this.sandboxSections = this.sandboxSections.filter((s) => s.id !== id);
    this.saveLayoutState();
  }

  clearHeader(): void {
    this.defaultHeaderHeight = null;
    this.headerRegions = {};
    this.resizeMode = null;
    this.saveLayoutState();
  }

  clearFooter(): void {
    this.defaultFooterHeight = null;
    this.footerRegions = {};
    this.resizeMode = null;
    this.saveLayoutState();
  }

  clearFullPage(): void {
    this.fullPagePages.delete(this.pageNumber);
    this.resizeMode = null;
    this.saveLayoutState();
  }

  setDefaultHeader(): void {
    const pageHeight = this.pageSizes[this.pageNumber]?.height || this.canvasHeight || 800;
    const defaultHeight = Math.min(Math.max(pageHeight * 0.18, 80), pageHeight * 0.5);
    this.defaultHeaderHeight = defaultHeight;
    this.headerRegions[this.pageNumber] = defaultHeight;
    this.captureMode = null;
    this.saveLayoutState();
  }

  setDefaultFooter(): void {
    const pageHeight = this.pageSizes[this.pageNumber]?.height || this.canvasHeight || 800;
    const defaultHeight = Math.min(Math.max(pageHeight * 0.18, 80), pageHeight * 0.5);
    this.defaultFooterHeight = defaultHeight;
    this.footerRegions[this.pageNumber] = defaultHeight;
    this.captureMode = null;
    this.saveLayoutState();
  }

  toggleFullPage(): void {
    if (this.fullPagePages.has(this.pageNumber)) {
      this.fullPagePages.delete(this.pageNumber);
    } else {
      this.fullPagePages.add(this.pageNumber);
    }
    this.saveLayoutState();
  }

  async renderNewPdf(): Promise<void> {
    if (!this.pdfUrl) {
      this.showToast('Load a PDF first.', 'info');
      return;
    }
    if (this.newPdfUrl) {
      URL.revokeObjectURL(this.newPdfUrl);
      this.newPdfUrl = null;
      this.newPdfSafeUrl = null;
    }
    try {
      const res = await fetch(this.pdfUrl);
      const bytes = await res.arrayBuffer();
      const sourceDoc = await PDFDocument.load(bytes);
      const newDoc = await PDFDocument.create();
      const font = await newDoc.embedFont(StandardFonts.Helvetica);
      const mappingEntries = Object.entries(this.mappings);

      const srcPages = sourceDoc.getPages();
      for (let i = 0; i < srcPages.length; i += 1) {
        const srcPage = srcPages[i];
        const size = this.pageSizes[i + 1] || srcPage.getSize();
        const pageWidth = size.width;
        const pageHeight = size.height;

        const fullFlag = this.copyWholeAll || this.fullPagePages.has(i + 1);
        const pageSections = this.sandboxSections
          .filter((s) => s.page === i + 1 && s.apply)
          .sort((a, b) => a.bbox.y - b.bbox.y);
        const pageHideSections = pageSections.filter((s) => s.mode === 'hide');
        const bodySections = pageSections.filter((s) => s.mode === 'section');
        const spacerSections = pageSections.filter((s) => s.mode === 'spacer');
        const repeatSections = pageSections.filter((s) => s.mode === 'repeat');
        const headerH = this.headerRegions[i + 1] ?? this.defaultHeaderHeight;
        const footerH = this.footerRegions[i + 1] ?? this.defaultFooterHeight;
        const pageMappings = mappingEntries.filter(([pdfId]) => {
          const obj = this.items.find((it) => it.id === pdfId);
          if (!obj || obj.page !== i + 1) return false;
          if (pageHideSections.some((sec) => this.boxInside(obj.bbox, sec.bbox))) return false;
          return true;
        });
        const hasContent =
          fullFlag ||
          bodySections.length > 0 ||
          spacerSections.length > 0 ||
          repeatSections.length > 0 ||
          pageMappings.length > 0 ||
          pageHideSections.length > 0;
        if (!hasContent) continue;

        type Block = {
          id: string;
          bbox: { x: number; y: number; width: number; height: number };
          height: number;
          mode: SectionMode;
          repeatPath?: string;
          repeatIndex?: number;
        };
        type Placement = { block: Block; shift: number; pageIdx: number };
        let placements: Placement[] = [];
        let newPage: any = null;
        let pageIdx = -1;

        if (fullFlag) {
          newPage = newDoc.addPage([pageWidth, pageHeight]);
          pageIdx = newDoc.getPageCount() - 1;
          const fullPage = await newDoc.embedPage(srcPage);
          newPage.drawPage(fullPage, { x: 0, y: 0, width: pageWidth, height: pageHeight });
          pageHideSections.forEach((sec) =>
            this.whiteOutBox(newPage, { width: pageWidth, height: pageHeight }, sec.bbox)
          );
          placements = [
            {
              block: {
                id: `full-${i + 1}`,
                bbox: { x: 0, y: 0, width: pageWidth, height: pageHeight },
                height: pageHeight,
                mode: 'section',
              },
              shift: 0,
              pageIdx,
            },
          ];
        } else {
          const blocks: Block[] = [];
          bodySections.forEach((sec) =>
            blocks.push({ id: sec.id, bbox: sec.bbox, height: sec.bbox.height, mode: sec.mode })
          );
          spacerSections.forEach((sec) =>
            blocks.push({ id: sec.id, bbox: sec.bbox, height: sec.bbox.height, mode: sec.mode })
          );
          repeatSections.forEach((sec) => {
            let count = this.getArrayFromSubmission(sec.repeatPath || '').length;
            console.info('[Repeat]', {
              path: sec.repeatPath,
              countFromSubmission: count,
              fallback: sec.repeatCount,
            });
            if (!count && (sec.repeatCount || 0) > 0) count = sec.repeatCount || 0;
            if (!count) count = 1;
            const blockH = (sec.blockHeight || sec.bbox.height) * 1.05;
            for (let r = 0; r < count; r += 1) {
              blocks.push({
                id: `${sec.id}#${r}`,
                bbox: sec.bbox,
                height: blockH,
                mode: sec.mode,
                repeatPath: sec.repeatPath || '',
                repeatIndex: r,
              });
            }
          });
          blocks.sort((a, b) => a.bbox.y - b.bbox.y);

          const startPage = (): { page: any; pageIdx: number } => {
            const page = newDoc.addPage([pageWidth, pageHeight]);
            const idx = newDoc.getPageCount() - 1;
            if (headerH) {
              const headerBBox = { x: 0, y: 0, width: pageWidth, height: headerH };
              const embeddedPromise = newDoc.embedPage(srcPage, {
                left: headerBBox.x,
                bottom: pageHeight - (headerBBox.y + headerBBox.height),
                right: headerBBox.x + headerBBox.width,
                top: pageHeight - headerBBox.y,
              });
              embeddedPromise.then((embedded) => {
                page.drawPage(embedded, {
                  x: headerBBox.x,
                  y: pageHeight - headerBBox.height,
                  width: headerBBox.width,
                  height: headerBBox.height,
                });
              });
            }
            return { page, pageIdx: idx };
          };

          const pageStartIdx = newDoc.getPageCount();
          ({ page: newPage, pageIdx } = startPage());
          let cursorY = pageHeight - (headerH || 0);
          const minY = footerH ? footerH : 0;

          for (const block of blocks) {
            if (cursorY - block.height < minY) {
              ({ page: newPage, pageIdx } = startPage());
              cursorY = pageHeight - (headerH || 0);
            }
            const yPos = cursorY - block.height;
            if (block.mode === 'spacer') {
              newPage.drawRectangle({
                x: block.bbox.x,
                y: yPos,
                width: block.bbox.width,
                height: block.height,
                color: rgb(1, 1, 1),
                borderColor: rgb(1, 1, 1),
              });
            } else {
              const embedded = await newDoc.embedPage(srcPage, {
                left: block.bbox.x,
                bottom: pageHeight - (block.bbox.y + block.bbox.height),
                right: block.bbox.x + block.bbox.width,
                top: pageHeight - block.bbox.y,
              });
              newPage.drawPage(embedded, {
                x: block.bbox.x,
                y: yPos,
                width: block.bbox.width,
                height: block.height,
              });
            }
            const newTop = pageHeight - (yPos + block.height);
            const shift = block.bbox.y - newTop;
            placements.push({ block, shift, pageIdx });
            cursorY = yPos;
          }

          if (footerH) {
            const pageEndIdx = newDoc.getPageCount() - 1;
            for (let p = pageStartIdx; p <= pageEndIdx; p += 1) {
              const footerBBox = { x: 0, y: pageHeight - footerH, width: pageWidth, height: footerH };
              const footerEmbed = await newDoc.embedPage(srcPage, {
                left: footerBBox.x,
                bottom: pageHeight - (footerBBox.y + footerBBox.height),
                right: footerBBox.x + footerBBox.width,
                top: pageHeight - footerBBox.y,
              });
              const page = newDoc.getPage(p);
              page.drawPage(footerEmbed, {
                x: footerBBox.x,
                y: 0,
                width: footerBBox.width,
                height: footerBBox.height,
              });
            }
          }
        }

        pageHideSections.forEach((sec) => {
          const placement = placements.find((pl) => this.boxInside(sec.bbox, pl.block.bbox));
          const shift = placement?.shift || 0;
          const targetPage = placement ? newDoc.getPage(placement.pageIdx) : newPage;
          const bbox = {
            x: sec.bbox.x,
            y: sec.bbox.y - shift,
            width: sec.bbox.width,
            height: sec.bbox.height,
          };
          this.whiteOutBox(targetPage, { width: pageWidth, height: pageHeight }, bbox);
        });

        for (const [pdfId, mapping] of pageMappings) {
          try {
            const obj = this.items.find((it) => it.id === pdfId);
            if (!obj) continue;
            const matchingPlacements = placements.filter((pl) => this.boxInside(obj.bbox, pl.block.bbox));
            const fallbackPlacement: Placement = {
              block: {
                id: `fallback-${pdfId}`,
                bbox: obj.bbox,
                height: obj.bbox.height,
                mode: 'section',
              },
              shift: 0,
              pageIdx,
            };
            const targets = matchingPlacements.length ? matchingPlacements : [fallbackPlacement];

            for (const placement of targets) {
              const targetPage = placement ? newDoc.getPage(placement.pageIdx) : newPage;
              const shift = placement?.shift || 0;
              const targetBBox = {
                x: obj.bbox.x,
                y: obj.bbox.y - shift,
                width: obj.bbox.width,
                height: obj.bbox.height,
              };

              const val = (() => {
                if (placement?.block.repeatPath !== undefined && placement.block.repeatIndex !== undefined) {
                  const arr = this.getArrayFromSubmission(placement.block.repeatPath);
                  const item = arr[placement.block.repeatIndex];
                  const relPath = this.pathRelativeTo(
                    mapping.resolvedPath || mapping.fieldKey || '',
                    placement.block.repeatPath
                  );
                  return this.getSubmissionValueForItem(item, relPath);
                }
                return this.getSubmissionValue(mapping.resolvedPath || '', mapping.fieldKey);
              })();

              if (mapping.optionValue) {
                const matches = this.optionMatches(val, mapping.optionValue);
                if (!matches) continue;
                this.drawMarkAt(targetPage, { width: pageWidth, height: pageHeight }, targetBBox, font);
              } else {
                if (val === undefined || val === null || val === '') continue;
                this.drawTextAt(targetPage, { width: pageWidth, height: pageHeight }, targetBBox, val, font);
              }
            }
          } catch (e) {
            console.warn('Failed to render mapping', mapping, e);
            continue;
          }
        }
      }

      if (newDoc.getPageCount() === 0) {
        this.showToast('Nothing selected to render. Map fields or select a layout block.', 'info');
        return;
      }

      const outBytes = await newDoc.save();
      const blob = new Blob([outBytes.buffer as ArrayBuffer], { type: 'application/pdf' });
      const url = URL.createObjectURL(blob);
      this.newPdfUrl = url;
      this.newPdfSafeUrl = this.sanitizer.bypassSecurityTrustResourceUrl(url);
      this.cdr.detectChanges();
    } catch (err) {
      console.error(err);
      this.showToast('Failed to render new PDF.', 'error');
    }
  }

  onStageMouseDown(event: MouseEvent): void {
    if (!this.pdf) return;
    if (this.captureMode === 'manual' && !this.manualMode) return;
    if (!this.captureMode && !this.manualMode) return;
    if (this.captureMode === 'header' && this.headerRegion) return;
    if (this.captureMode === 'footer' && this.footerRegion) return;
    const canvasRect = this.pdfCanvasRef.nativeElement.getBoundingClientRect();
    this.dragStart = { x: event.clientX - canvasRect.left, y: event.clientY - canvasRect.top };
    this.dragRect = { left: this.dragStart.x, top: this.dragStart.y, width: 0, height: 0 };
  }

  onStageMouseMove(event: MouseEvent): void {
    if (!this.pdf || !this.dragStart) return;
    const canvasRect = this.pdfCanvasRef.nativeElement.getBoundingClientRect();
    const currentX = event.clientX - canvasRect.left;
    const currentY = event.clientY - canvasRect.top;
    const allowFreeWidth = this.manualMode || this.captureMode === 'manual';
    const left = allowFreeWidth ? Math.max(0, Math.min(this.dragStart.x, currentX)) : 0;
    const width = allowFreeWidth
      ? Math.min(this.canvasWidth - left, Math.abs(currentX - this.dragStart.x))
      : this.canvasWidth;
    const top = Math.max(0, Math.min(this.dragStart.y, currentY));
    const height = Math.min(this.canvasHeight - top, Math.abs(currentY - this.dragStart.y));
    this.dragRect = { left, top, width, height };
  }

  onStageMouseUp(): void {
    if (!this.pdf || !this.dragStart || !this.dragRect) {
      this.dragStart = null;
      this.dragRect = null;
      return;
    }
    const { left, top, width, height } = this.dragRect;
    const allowFreeWidth = this.manualMode || this.captureMode === 'manual';
    const pdfX = allowFreeWidth ? left / this.scale : 0;
    const pdfY = top / this.scale;
    const pdfW = allowFreeWidth ? width / this.scale : this.canvasWidth / this.scale;
    const pdfH = height / this.scale;

    if (width >= 4 && height >= 4) {
      if (this.captureMode === 'header') {
        const clampedH = Math.min(pdfH, this.canvasHeight / this.scale);
        this.defaultHeaderHeight = clampedH;
        this.headerRegions[this.pageNumber] = clampedH;
      } else if (this.captureMode === 'footer') {
        const clampedH = Math.min(pdfH, this.canvasHeight / this.scale);
        this.defaultFooterHeight = clampedH;
        this.footerRegions[this.pageNumber] = clampedH;
      } else if (this.captureMode === 'repeat' || this.captureMode === 'hide') {
        const id = `section-${Date.now()}`;
        const mode: SectionMode = this.captureMode === 'repeat' ? 'repeat' : 'hide';
        this.sandboxSections = [
          ...this.sandboxSections,
          {
            id,
            name: `${mode === 'repeat' ? 'Repeat block' : 'Hide block'} ${this.sandboxSections.length + 1}`,
            page: this.pageNumber,
            bbox: { x: pdfX, y: pdfY, width: pdfW, height: pdfH },
            mode,
            apply: true,
            blockHeight: pdfH,
            repeatCount: 1,
          },
        ];
      } else if (this.captureMode === 'section' || this.captureMode === 'spacer') {
        const id = `section-${Date.now()}`;
        this.sandboxSections = [
          ...this.sandboxSections,
          {
            id,
            name:
              this.captureMode === 'spacer'
                ? `Spacer ${this.sandboxSections.length + 1}`
                : `Section ${this.sandboxSections.length + 1}`,
            page: this.pageNumber,
            bbox: { x: pdfX, y: pdfY, width: pdfW, height: pdfH },
            mode: this.captureMode === 'spacer' ? 'spacer' : 'section',
            apply: true,
          },
        ];
      } else if (this.manualMode || this.captureMode === 'manual') {
        const id = `manual-${Date.now()}`;
        this.items = [
          ...this.items,
          {
            id,
            page: this.pageNumber,
            text: 'Manual region',
            bbox: { x: pdfX, y: pdfY, width: pdfW, height: pdfH },
            fieldType: 'text',
          },
        ];
        this.selectedId = id;
      }
    }

    this.dragStart = null;
    this.dragRect = null;
    this.captureMode = this.captureMode === 'manual' ? 'manual' : null;
    this.cdr.detectChanges();
    this.saveLayoutState();
  }

  toggleManualMode(): void {
    if (!this.manualAvailable) return;
    this.manualMode = !this.manualMode;
    if (!this.manualMode) {
      this.dragStart = null;
      this.dragRect = null;
    }
    this.cdr.detectChanges();
  }

  async detectSuggestionsAllPages(): Promise<void> {
    if (!this.pdf) {
      this.showToast('Load a PDF first.', 'info');
      return;
    }
      this.showToast('Detecting lines, checkboxes, and tables...', 'info');
    const detectScale = 1.5;
    const results: Suggestion[] = [];
    let lineCount = 0;
    let checkboxCount = 0;
    for (let pageNum = 1; pageNum <= this.pdf.numPages; pageNum += 1) {
      const page = await this.pdf.getPage(pageNum);
      const viewport = page.getViewport({ scale: detectScale });
      const canvas = document.createElement('canvas');
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) continue;
      await page.render({ canvasContext: ctx, viewport }).promise;
      const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const lines = this.detectHorizontalLines(imageData, detectScale, pageNum);
      const boxes = this.detectCheckboxes(imageData, detectScale, pageNum);
      const cells = this.detectTableCells(imageData, detectScale, pageNum);
      lineCount += lines.length;
      checkboxCount += boxes.length;
      if (cells.length) {
        let filteredLines = lines;
        const bounds = this.getSuggestionBounds(cells);
        if (bounds) {
          filteredLines = lines.filter((line) => !this.suggestionIntersectsBounds(line, bounds));
        }
        results.push(...filteredLines, ...boxes, ...cells);
      } else {
        results.push(...lines, ...boxes);
      }
    }
    this.suggestions = results;
    if (!results.length) {
        this.showToast('No lines, checkboxes, or tables detected.', 'info');
    } else {
      this.showToast('Detection complete. Click on a line or checkbox to add.', 'success');
    }
    this.cdr.detectChanges();
  }

  private detectHorizontalLines(imageData: ImageData, scale: number, page: number): Suggestion[] {
    const { width, height, data } = imageData;
    const minLen = Math.max(80, Math.floor(width * 0.2));
    const segments: { y: number; x1: number; x2: number }[] = [];
    const isDark = (idx: number) => {
      const r = data[idx];
      const g = data[idx + 1];
      const b = data[idx + 2];
      const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      return lum < 160;
    };

    for (let y = 0; y < height; y += 1) {
      let runStart = -1;
      for (let x = 0; x < width; x += 1) {
        const idx = (y * width + x) * 4;
        const dark = isDark(idx);
        if (dark) {
          if (runStart === -1) runStart = x;
        } else if (runStart !== -1) {
          const runLen = x - runStart;
          if (runLen >= minLen) {
            segments.push({ y, x1: runStart, x2: x });
          }
          runStart = -1;
        }
      }
      if (runStart !== -1) {
        const runLen = width - runStart;
        if (runLen >= minLen) {
          segments.push({ y, x1: runStart, x2: width });
        }
      }
    }

    const merged: { y1: number; y2: number; x1: number; x2: number }[] = [];
    for (const seg of segments) {
      const prev = merged[merged.length - 1];
      if (
        prev &&
        Math.abs(seg.y - prev.y2) <= 1 &&
        seg.x1 <= prev.x2 + 8 &&
        seg.x2 >= prev.x1 - 8
      ) {
        prev.y2 = seg.y;
        prev.x1 = Math.min(prev.x1, seg.x1);
        prev.x2 = Math.max(prev.x2, seg.x2);
      } else {
        merged.push({ y1: seg.y, y2: seg.y, x1: seg.x1, x2: seg.x2 });
      }
    }

    return merged.map((m, idx) => {
      const x = m.x1 / scale;
      const y = m.y1 / scale;
      const w = (m.x2 - m.x1) / scale;
      const h = Math.max(2, (m.y2 - m.y1 + 1) / scale);
      return {
        id: `suggest-line-${page}-${idx}`,
        page,
        bbox: { x, y, width: w, height: h },
        kind: 'line',
      };
    });
  }

  private detectCheckboxes(imageData: ImageData, scale: number, page: number): Suggestion[] {
    const { width, height, data } = imageData;
    const dark = new Uint8Array(width * height);
    for (let i = 0; i < width * height; i += 1) {
      const idx = i * 4;
      const lum = 0.2126 * data[idx] + 0.7152 * data[idx + 1] + 0.0722 * data[idx + 2];
      dark[i] = lum < 150 ? 1 : 0;
    }

    const visited = new Uint8Array(width * height);
    const suggestions: Suggestion[] = [];
    const stack: number[] = [];
    for (let i = 0; i < dark.length; i += 1) {
      if (!dark[i] || visited[i]) continue;
      let minX = width;
      let maxX = 0;
      let minY = height;
      let maxY = 0;
      const pixels: number[] = [];
      stack.length = 0;
      stack.push(i);
      visited[i] = 1;
      while (stack.length) {
        const p = stack.pop() as number;
        pixels.push(p);
        const x = p % width;
        const y = Math.floor(p / width);
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
        const neighbors = [p - 1, p + 1, p - width, p + width];
        for (const n of neighbors) {
          if (n < 0 || n >= dark.length) continue;
          if (!dark[n] || visited[n]) continue;
          visited[n] = 1;
          stack.push(n);
        }
      }

      const boxW = maxX - minX + 1;
      const boxH = maxY - minY + 1;
      if (boxW < 8 || boxH < 8 || boxW > 30 || boxH > 30) continue;
      const ratio = boxW / boxH;
      if (ratio < 0.7 || ratio > 1.3) continue;
      const area = boxW * boxH;
      const fillRatio = pixels.length / area;
      if (fillRatio < 0.08 || fillRatio > 0.6) continue;

      let borderCount = 0;
      let innerCount = 0;
      for (const p of pixels) {
        const x = p % width;
        const y = Math.floor(p / width);
        if (x <= minX + 1 || x >= maxX - 1 || y <= minY + 1 || y >= maxY - 1) {
          borderCount += 1;
        } else {
          innerCount += 1;
        }
      }
      if (borderCount / pixels.length < 0.5) continue;
      if (innerCount / area > 0.2) continue;

      suggestions.push({
        id: `suggest-checkbox-${page}-${suggestions.length}`,
        page,
        bbox: {
          x: minX / scale,
          y: minY / scale,
          width: boxW / scale,
          height: boxH / scale,
        },
        kind: 'checkbox',
      });
    }

      return suggestions;
    }

  private detectTableCells(imageData: ImageData, scale: number, page: number): Suggestion[] {
      const { width, height, data } = imageData;
      const minHLen = Math.max(80, Math.floor(width * 0.15));
      const minVLen = Math.max(80, Math.floor(height * 0.12));
      const isDark = (idx: number) => {
        const r = data[idx];
        const g = data[idx + 1];
        const b = data[idx + 2];
        const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
        return lum < 160;
      };

      const hSegments: { y: number; x1: number; x2: number }[] = [];
      for (let y = 0; y < height; y += 1) {
        let runStart = -1;
        for (let x = 0; x < width; x += 1) {
          const idx = (y * width + x) * 4;
          const dark = isDark(idx);
          if (dark) {
            if (runStart === -1) runStart = x;
          } else if (runStart !== -1) {
            const runLen = x - runStart;
            if (runLen >= minHLen) {
              hSegments.push({ y, x1: runStart, x2: x - 1 });
            }
            runStart = -1;
          }
        }
        if (runStart !== -1) {
          const runLen = width - runStart;
          if (runLen >= minHLen) {
            hSegments.push({ y, x1: runStart, x2: width - 1 });
          }
        }
      }

      const vSegments: { x: number; y1: number; y2: number }[] = [];
      for (let x = 0; x < width; x += 1) {
        let runStart = -1;
        for (let y = 0; y < height; y += 1) {
          const idx = (y * width + x) * 4;
          const dark = isDark(idx);
          if (dark) {
            if (runStart === -1) runStart = y;
          } else if (runStart !== -1) {
            const runLen = y - runStart;
            if (runLen >= minVLen) {
              vSegments.push({ x, y1: runStart, y2: y - 1 });
            }
            runStart = -1;
          }
        }
        if (runStart !== -1) {
          const runLen = height - runStart;
          if (runLen >= minVLen) {
            vSegments.push({ x, y1: runStart, y2: height - 1 });
          }
        }
      }

      const mergeHorizontal = (segments: { y: number; x1: number; x2: number }[]) => {
        if (!segments.length) return [];
        const sorted = [...segments].sort((a, b) => (a.y - b.y) || (a.x1 - b.x1));
        const tol = 2;
        const gap = 6;
        const lines: { y: number; x1: number; x2: number }[] = [];
        let group: { y: number; x1: number; x2: number }[] = [];
        let groupY = sorted[0].y;
        const flushGroup = () => {
          if (!group.length) return;
          const yAvg = group.reduce((sum, seg) => sum + seg.y, 0) / group.length;
          const byX = [...group].sort((a, b) => a.x1 - b.x1);
          let cur = { ...byX[0] };
          for (let i = 1; i < byX.length; i += 1) {
            const seg = byX[i];
            if (seg.x1 <= cur.x2 + gap) {
              cur.x2 = Math.max(cur.x2, seg.x2);
            } else {
              lines.push({ y: yAvg, x1: cur.x1, x2: cur.x2 });
              cur = { ...seg };
            }
          }
          lines.push({ y: yAvg, x1: cur.x1, x2: cur.x2 });
          group = [];
        };
        for (const seg of sorted) {
          if (Math.abs(seg.y - groupY) <= tol) {
            group.push(seg);
            groupY = (groupY * (group.length - 1) + seg.y) / group.length;
          } else {
            flushGroup();
            group = [seg];
            groupY = seg.y;
          }
        }
        flushGroup();
        return lines;
      };

      const mergeVertical = (segments: { x: number; y1: number; y2: number }[]) => {
        if (!segments.length) return [];
        const sorted = [...segments].sort((a, b) => (a.x - b.x) || (a.y1 - b.y1));
        const tol = 2;
        const gap = 6;
        const lines: { x: number; y1: number; y2: number }[] = [];
        let group: { x: number; y1: number; y2: number }[] = [];
        let groupX = sorted[0].x;
        const flushGroup = () => {
          if (!group.length) return;
          const xAvg = group.reduce((sum, seg) => sum + seg.x, 0) / group.length;
          const byY = [...group].sort((a, b) => a.y1 - b.y1);
          let cur = { ...byY[0] };
          for (let i = 1; i < byY.length; i += 1) {
            const seg = byY[i];
            if (seg.y1 <= cur.y2 + gap) {
              cur.y2 = Math.max(cur.y2, seg.y2);
            } else {
              lines.push({ x: xAvg, y1: cur.y1, y2: cur.y2 });
              cur = { ...seg };
            }
          }
          lines.push({ x: xAvg, y1: cur.y1, y2: cur.y2 });
          group = [];
        };
        for (const seg of sorted) {
          if (Math.abs(seg.x - groupX) <= tol) {
            group.push(seg);
            groupX = (groupX * (group.length - 1) + seg.x) / group.length;
          } else {
            flushGroup();
            group = [seg];
            groupX = seg.x;
          }
        }
        flushGroup();
        return lines;
      };

      let hLines = mergeHorizontal(hSegments).filter((l) => l.x2 - l.x1 >= minHLen);
      let vLines = mergeVertical(vSegments).filter((l) => l.y2 - l.y1 >= minVLen);

      const intersects = (h: { y: number; x1: number; x2: number }, v: { x: number; y1: number; y2: number }) =>
        v.x >= h.x1 && v.x <= h.x2 && h.y >= v.y1 && h.y <= v.y2;

      hLines = hLines.filter((h) => vLines.filter((v) => intersects(h, v)).length >= 2);
      vLines = vLines.filter((v) => hLines.filter((h) => intersects(h, v)).length >= 2);
      if (hLines.length < 2 || vLines.length < 2) return [];

      hLines.sort((a, b) => a.y - b.y);
      vLines.sort((a, b) => a.x - b.x);

      const suggestions: Suggestion[] = [];
      const minCellW = 25;
      const minCellH = 12;
      const tol = 3;
      const seen = new Set<string>();
      for (let i = 0; i < hLines.length - 1; i += 1) {
        const top = hLines[i];
        const bottom = hLines[i + 1];
        const cellH = bottom.y - top.y;
        if (cellH < minCellH) continue;
        for (let j = 0; j < vLines.length - 1; j += 1) {
          const left = vLines[j];
          const right = vLines[j + 1];
          const cellW = right.x - left.x;
          if (cellW < minCellW) continue;
          const topCovers = top.x1 - tol <= left.x && top.x2 + tol >= right.x;
          const bottomCovers = bottom.x1 - tol <= left.x && bottom.x2 + tol >= right.x;
          const leftCovers = left.y1 - tol <= top.y && left.y2 + tol >= bottom.y;
          const rightCovers = right.y1 - tol <= top.y && right.y2 + tol >= bottom.y;
          if (!topCovers || !bottomCovers || !leftCovers || !rightCovers) continue;
          const key = `${Math.round(left.x)}-${Math.round(top.y)}-${Math.round(cellW)}-${Math.round(cellH)}`;
          if (seen.has(key)) continue;
          seen.add(key);
          suggestions.push({
            id: `suggest-cell-${page}-${suggestions.length}`,
            page,
            bbox: {
              x: left.x / scale,
              y: top.y / scale,
              width: cellW / scale,
              height: cellH / scale,
            },
            kind: 'cell',
          });
        }
      }

      return suggestions.length >= 4 ? suggestions : [];
    }

  private getSuggestionBounds(suggestions: Suggestion[]): { x1: number; y1: number; x2: number; y2: number } | null {
    if (!suggestions.length) return null;
    let x1 = Number.POSITIVE_INFINITY;
    let y1 = Number.POSITIVE_INFINITY;
    let x2 = Number.NEGATIVE_INFINITY;
    let y2 = Number.NEGATIVE_INFINITY;
    for (const s of suggestions) {
      x1 = Math.min(x1, s.bbox.x);
      y1 = Math.min(y1, s.bbox.y);
      x2 = Math.max(x2, s.bbox.x + s.bbox.width);
      y2 = Math.max(y2, s.bbox.y + s.bbox.height);
    }
    if (!Number.isFinite(x1) || !Number.isFinite(y1) || !Number.isFinite(x2) || !Number.isFinite(y2)) {
      return null;
    }
    return { x1, y1, x2, y2 };
  }

  private suggestionIntersectsBounds(
    suggestion: Suggestion,
    bounds: { x1: number; y1: number; x2: number; y2: number }
  ): boolean {
    const left = suggestion.bbox.x;
    const right = suggestion.bbox.x + suggestion.bbox.width;
    const top = suggestion.bbox.y;
    const bottom = suggestion.bbox.y + suggestion.bbox.height;
    const intersectsX = right >= bounds.x1 && left <= bounds.x2;
    const intersectsY = bottom >= bounds.y1 && top <= bounds.y2;
    return intersectsX && intersectsY;
  }

  startResize(mode: 'header' | 'footer', event: MouseEvent): void {
    event.stopPropagation();
    this.resizeMode = mode;
    this.resizeStartY = event.clientY;
    this.resizeStartHeight =
      mode === 'header'
        ? this.headerRegion?.height || 0
        : this.footerRegion?.height || 0;
  }

  startSectionDrag(secId: string, type: 'move' | 'resize-top' | 'resize-bottom', event: MouseEvent): void {
    event.stopPropagation();
    this.sectionDragId = secId;
    this.sectionDragType = type;
    this.sectionDragStartY = event.clientY;
    const sec = this.sandboxSections.find((s) => s.id === secId);
    if (sec) {
      this.sectionDragStartBox = { y: sec.bbox.y, height: sec.bbox.height };
    }
  }

  private showToast(message: string, type: 'info' | 'error' | 'success'): void {
    this.toastMessage = message;
    this.toastType = type;
    if (this.toastTimeout) {
      window.clearTimeout(this.toastTimeout);
    }
    this.toastTimeout = window.setTimeout(() => {
      this.toastMessage = null;
      this.toastTimeout = null;
      this.cdr.detectChanges();
    }, 3500);
    this.cdr.detectChanges();
  }

  private saveLayoutState(): void {
    try {
      const state = {
        mappings: this.mappings,
        sandboxSections: this.sandboxSections,
        headerRegions: this.headerRegions,
        footerRegions: this.footerRegions,
        defaultHeaderHeight: this.defaultHeaderHeight,
        defaultFooterHeight: this.defaultFooterHeight,
        fullPagePages: Array.from(this.fullPagePages),
        copyWholeAll: this.copyWholeAll,
      };
      localStorage.setItem(this.storageKey, JSON.stringify(state));
    } catch (err) {
      console.warn('Failed to save layout state', err);
    }
  }

  private loadLayoutState(): void {
    try {
      const raw = localStorage.getItem(this.storageKey);
      if (!raw) return;
      const state = JSON.parse(raw);
      if (state.mappings) this.mappings = state.mappings;
      if (state.sandboxSections) this.sandboxSections = state.sandboxSections;
      if (state.headerRegions) this.headerRegions = state.headerRegions;
      if (state.footerRegions) this.footerRegions = state.footerRegions;
      if (state.defaultHeaderHeight !== undefined) this.defaultHeaderHeight = state.defaultHeaderHeight;
      if (state.defaultFooterHeight !== undefined) this.defaultFooterHeight = state.defaultFooterHeight;
      if (Array.isArray(state.fullPagePages)) this.fullPagePages = new Set<number>(state.fullPagePages);
      if (state.copyWholeAll !== undefined) this.copyWholeAll = state.copyWholeAll;
      this.cdr.detectChanges();
    } catch (err) {
      console.warn('Failed to load layout state', err);
    }
  }

  private getSubmissionValue(path: string | null | undefined, fallbackKey: string | undefined): unknown {
    if (!path && !fallbackKey) return '';
    const map = this.submissionMap || {};
    const variants: (string | undefined)[] = [];
    if (path) variants.push(path);
    if (fallbackKey) variants.push(fallbackKey);
    if (path) {
      const parts = path.split('.');
      if (parts.length > 1) {
        const root = parts[0];
        variants.push(`${root}.${fallbackKey || parts[parts.length - 1]}`);
      }
    }
    for (const p of variants) {
      if (p && map[p] !== undefined && map[p] !== null && map[p] !== '') return map[p];
    }
    return '';
  }

  private getArrayFromSubmission(path: string): any[] {
    if (!path || !this.submission || typeof this.submission !== 'object') return [];
    const parts = path.split('.').filter(Boolean);
    let cur: any = this.submission;
    for (const p of parts) {
      if (cur && typeof cur === 'object' && p in cur) {
        cur = cur[p];
      } else {
        return [];
      }
    }
    return Array.isArray(cur) ? cur : [];
  }

  private getSubmissionValueForItem(item: any, path: string | undefined): unknown {
    if (!path) return '';
    const parts = path.split('.').filter(Boolean);
    let cur: any = item;
    for (const p of parts) {
      if (cur && typeof cur === 'object' && p in cur) {
        cur = cur[p];
      } else {
        return '';
      }
    }
    return cur;
  }

  private pathRelativeTo(path: string, repeatPath: string): string {
    if (!path || !repeatPath) return path;
    if (!path.startsWith(repeatPath)) return path;
    let rest = path.slice(repeatPath.length);
    if (rest.startsWith('.')) rest = rest.slice(1);
    rest = rest.replace(/^\d+\./, '');
    return rest || path;
  }

  private drawTextAt(
    page: any,
    pageSize: { width: number; height: number },
    bbox: { x: number; y: number; width: number; height: number },
    val: unknown,
    font: any
  ): void {
    const x = bbox.x + 4;
    const bottomY = pageSize.height - (bbox.y + bbox.height);
    const size = Math.min(12, bbox.height * 0.6);
    const y = bottomY + (bbox.height - size) / 2;
    page.drawText(String(val), {
      x,
      y,
      size,
      font,
      color: rgb(0, 0, 0),
    });
  }

  private drawMarkAt(
    page: any,
    pageSize: { width: number; height: number },
    bbox: { x: number; y: number; width: number; height: number },
    font: any
  ): void {
    const bottomY = pageSize.height - (bbox.y + bbox.height);
    const w = bbox.width;
    const h = bbox.height;
    const stroke = Math.max(0.8, Math.min(w, h) * 0.08);
    const x0 = bbox.x + w * 0.2;
    const y0 = bottomY + h * 0.45;
    const x1 = bbox.x + w * 0.45;
    const y1 = bottomY + h * 0.2;
    const x2 = bbox.x + w * 0.8;
    const y2 = bottomY + h * 0.8;
    page.drawLine({ start: { x: x0, y: y0 }, end: { x: x1, y: y1 }, color: rgb(0, 0.45, 0), thickness: stroke });
    page.drawLine({ start: { x: x1, y: y1 }, end: { x: x2, y: y2 }, color: rgb(0, 0.45, 0), thickness: stroke });
  }

  private optionMatches(val: unknown, optionValue: unknown): boolean {
    if (val === undefined || val === null) return false;
    const opt = String(optionValue ?? '').trim().toLowerCase();
    if (!opt) return false;
    const valStr = String(val).trim().toLowerCase();
    if (valStr === opt) return true;
    const truthy = new Set(['true', 'yes', '1', 'on']);
    const falsy = new Set(['false', 'no', '0', 'off']);
    if (truthy.has(opt) && truthy.has(valStr)) return true;
    if (falsy.has(opt) && falsy.has(valStr)) return true;
    return false;
  }

  private whiteOutBox(
    page: any,
    pageSize: { width: number; height: number },
    bbox: { x: number; y: number; width: number; height: number }
  ): void {
    const bottomY = pageSize.height - (bbox.y + bbox.height);
    page.drawRectangle({
      x: bbox.x,
      y: bottomY,
      width: bbox.width,
      height: bbox.height,
      color: rgb(1, 1, 1),
      borderColor: rgb(1, 1, 1),
    });
  }

  private boxInside(inner: { x: number; y: number; width: number; height: number }, outer: { x: number; y: number; width: number; height: number }): boolean {
    return (
      inner.x >= outer.x &&
      inner.y >= outer.y &&
      inner.x + inner.width <= outer.x + outer.width &&
      inner.y + inner.height <= outer.y + outer.height
    );
  }

  async exportFilledPdf(): Promise<void> {
    if (!this.pdfUrl) {
      this.showToast('Load a PDF first.', 'info');
      return;
    }
    const entries = Object.entries(this.mappings);
    if (!entries.length) {
      this.showToast('Add at least one mapping.', 'info');
      return;
    }
    try {
      const res = await fetch(this.pdfUrl);
      const bytes = await res.arrayBuffer();
      const pdfDoc = await PDFDocument.load(bytes);
      const font = await pdfDoc.embedFont(StandardFonts.Helvetica);

      const activeHide = this.sandboxSections.filter((s) => s.apply && s.mode === 'hide');
      const activeRepeat = this.sandboxSections.filter((s) => s.apply && s.mode === 'repeat');

      const repeatEntries: [string, Mapping][] = [];
      const normalEntries: [string, Mapping][] = [];

      entries.forEach((entry) => {
        const [pdfId] = entry;
        const obj = this.items.find((i) => i.id === pdfId);
        if (!obj) return;
        if (activeHide.some((h) => h.page === obj.page && this.boxInside(obj.bbox, h.bbox))) return;
        const repeatSec = activeRepeat.find((r) => r.page === obj.page && this.boxInside(obj.bbox, r.bbox));
        if (repeatSec) repeatEntries.push(entry);
        else normalEntries.push(entry);
      });

      // Draw normal entries
      // First, white-out hidden sections on their respective pages
      const pages = pdfDoc.getPages();
      activeHide.forEach((h) => {
        const idx = h.page - 1;
        const page = pages[idx];
        if (!page) return;
        const size = this.pageSizes[h.page] || page.getSize();
        this.whiteOutBox(page, size, h.bbox);
      });

      normalEntries.forEach(([pdfId, mapping]) => {
        const obj = this.items.find((i) => i.id === pdfId);
        if (!obj) return;
        const val = this.getSubmissionValue(mapping.resolvedPath || '', mapping.fieldKey);
        if (!val) return;
        const page = pdfDoc.getPage(obj.page - 1);
        const pageSize = this.pageSizes[obj.page] || page.getSize();
        this.drawTextAt(page, pageSize, obj.bbox, val, font);
      });

      // Handle repeating sections stacked on pages
      for (const sec of activeRepeat) {
        const repeatObjs = repeatEntries
          .map(([pdfId, mapping]) => {
            const obj = this.items.find((i) => i.id === pdfId);
            if (!obj) return null;
            if (obj.page !== sec.page) return null;
            if (!this.boxInside(obj.bbox, sec.bbox)) return null;
            return { pdfId, mapping, obj };
          })
          .filter(Boolean) as { pdfId: string; mapping: Mapping; obj: PdfObject }[];
        const templatePageIndex = sec.page - 1;
        const templatePage = pdfDoc.getPage(templatePageIndex);
        const templateSize = this.pageSizes[sec.page] || templatePage.getSize();
        const blockHeight = sec.blockHeight || sec.bbox.height || 50;
        const usableHeight = templateSize.height - sec.bbox.y - 10;
        const itemsPerPage = Math.max(1, Math.floor(usableHeight / blockHeight));
        let arrayVal = this.getArrayFromSubmission(sec.repeatPath || '');
        if (!arrayVal.length && (sec.repeatCount || 0) > 0) {
          arrayVal = Array(sec.repeatCount).fill({});
        }
        if (!arrayVal.length) continue;

        let remaining = [...arrayVal];
        let currentPage = templatePage;
        let currentPageSize = templateSize;
        let pageIndex = templatePageIndex;

        while (remaining.length) {
          // Apply hide sections to the current page
          activeHide
            .filter((h) => h.page === sec.page)
            .forEach((h) => this.whiteOutBox(currentPage, currentPageSize, h.bbox));

          const chunk = remaining.splice(0, itemsPerPage);
          chunk.forEach((itemVal, idx) => {
            repeatObjs.forEach(({ mapping, obj }) => {
              const effectivePath = this.pathRelativeTo(
                mapping.resolvedPath || mapping.fieldKey || '',
                sec.repeatPath || ''
              );
              const val = this.getSubmissionValueForItem(itemVal, effectivePath);
              if (val === undefined || val === null || val === '') return;
              const yOffset = blockHeight * idx;
              const shiftedBox = {
                x: obj.bbox.x,
                y: obj.bbox.y + yOffset,
                width: obj.bbox.width,
                height: obj.bbox.height,
              };
              this.drawTextAt(currentPage, currentPageSize, shiftedBox, val, font);
            });
          });

          if (remaining.length) {
            const [copy] = await pdfDoc.copyPages(pdfDoc, [templatePageIndex]);
            pdfDoc.addPage(copy);
            currentPage = copy;
            currentPageSize = copy.getSize();
            pageIndex = pdfDoc.getPages().length - 1;
          }
        }
      }

      const filledBytes = await pdfDoc.save();
      const blob = new Blob([filledBytes.buffer as ArrayBuffer], { type: 'application/pdf' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'filled.pdf';
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      console.error(err);
      this.showToast('Failed to export filled PDF.', 'error');
    }
  }

  private flattenSubmission(obj: any, prefix: string[] = [], out: Record<string, unknown> = {}): Record<string, unknown> {
    if (obj === null || obj === undefined) return out;
    const key = prefix.join('.');
    if (typeof obj !== 'object') {
      out[key] = obj;
      return out;
    }
    if (Array.isArray(obj)) {
      obj.forEach((val, idx) => this.flattenSubmission(val, prefix.concat(String(idx)), out));
    } else {
      Object.entries(obj).forEach(([k, v]) => this.flattenSubmission(v, prefix.concat(k), out));
    }
    return out;
  }

  private flattenForm(components: any[] = [], parentPath: string[] = [], currentTab = 'All'): FormField[] {
    const fields: FormField[] = [];
    components.forEach((comp) => {
      if (!comp) return;
      const includeKey =
        comp.key &&
        !['fieldset', 'panel', 'well', 'htmlelement', 'content', 'button', 'tabs', 'columns'].includes(
          comp.type
        );
      const nextPath = parentPath.concat(includeKey ? comp.key : []);
      if (comp.type === 'container' && Array.isArray(comp.components)) {
        fields.push(...this.flattenForm(comp.components, nextPath, currentTab));
        return;
      }
      if (comp.type === 'tabs' && Array.isArray(comp.components)) {
        comp.components.forEach((tab: any) => {
          const tabName = tab.label || tab.key || 'Tab';
          fields.push(...this.flattenForm(tab.components || [], nextPath, tabName));
        });
        return;
      }
      if (comp.type === 'columns' && Array.isArray(comp.columns)) {
        comp.columns.forEach((col: any) =>
          fields.push(...this.flattenForm(col.components || [], nextPath, currentTab))
        );
        return;
      }
      if (Array.isArray(comp.components)) {
        fields.push(...this.flattenForm(comp.components, nextPath, currentTab));
      }
      const isField = comp.input === true && comp.key && !LAYOUT_TYPES.has(comp.type);
      if (isField) {
        const path = nextPath.filter(Boolean).join('.');
        // Radio: expand options
        if (comp.type === 'radio' && Array.isArray(comp.values)) {
          // Base radio field (for text mapping)
          fields.push({
            key: comp.key,
            label: comp.label || comp.key,
            path,
            type: comp.type || 'radio',
            tab: currentTab || 'All',
            selectId: path,
          });
          // Option-level fields for ticking specific choices
          comp.values.forEach((opt: any) => {
            const optLabel = opt.label || opt.value || 'Option';
            const selectId = `${path}::${opt.value || optLabel}`;
            fields.push({
              key: comp.key,
              label: `${comp.label || comp.key} - ${optLabel}`,
              path,
              type: comp.type || 'radio',
              tab: currentTab || 'All',
              selectId,
              optionValue: opt.value || optLabel,
            });
          });
        } else {
          fields.push({
            key: comp.key,
            label: comp.label || comp.key,
            path,
            type: comp.type || 'text',
            tab: currentTab || 'All',
            selectId: path,
          });
        }
      }
    });
    return fields;
  }
}
