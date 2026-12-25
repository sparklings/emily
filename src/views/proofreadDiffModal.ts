import { App, Editor, Modal, Notice } from 'obsidian';
import { ProofreadDiffItem, ProofreadSelectionRange } from '../types/proofread';
import { resolveEditorRange } from '../utils/editorRangeResolver';
import { MarkdownFormatStripOptions } from '../types/translation';
import { getTranslation } from '../i18n';
import { MarkdownFormatter } from '../core/markdownFormatter';

/**
 * 마크다운 교열 제안 대조 검토 모달 클래스
 * - AI가 제안한 맞춤법/문법 교정 항목을 목록으로 렌더링
 * - 항목별 개별 승인/거부 체크박스 및 에디터 위치 점프 기능
 * - 선택 영역(Selection) 또는 전체 문서(All) 무손실 치환 보장
 */
export class ProofreadDiffModal extends Modal {
  private items: ProofreadDiffItem[];
  private editor: Editor;
  private onApplyCallback?: (appliedItems: ProofreadDiffItem[]) => void;
  private onCancelCallback?: () => void;
  private displayLang?: string;
  private selectionRange?: ProofreadSelectionRange;
  private formatStripOptions?: MarkdownFormatStripOptions;
  private hasApplied: boolean = false;
  private backdropClickHandler?: (e: MouseEvent) => void;
  private backdropMouseDownHandler?: (e: MouseEvent) => void;

  constructor(
    app: App,
    editor: Editor,
    items: ProofreadDiffItem[],
    onApply?: (appliedItems: ProofreadDiffItem[]) => void,
    onCancel?: () => void,
    displayLang?: string,
    selectionRange?: ProofreadSelectionRange,
    formatStripOptions?: MarkdownFormatStripOptions
  ) {
    super(app);
    this.editor = editor;
    this.items = items;
    this.onApplyCallback = onApply;
    this.onCancelCallback = onCancel;
    this.displayLang = displayLang;
    this.selectionRange = selectionRange;
    this.formatStripOptions = formatStripOptions;
  }

  onOpen() {
    const { contentEl } = this;
    contentEl.empty();
    const t = getTranslation(this.displayLang);

    // Prevent accidental dismissals from clicks outside the modal
    this.backdropClickHandler = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      if (target && !this.modalEl.contains(target)) {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        this.shakeModal();
        new Notice(t.diffModal.outsideDismissNotice, 2500);
      }
    };

    this.backdropMouseDownHandler = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      if (target && !this.modalEl.contains(target)) {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
      }
    };

    this.containerEl.addEventListener('click', this.backdropClickHandler, { capture: true });
    this.containerEl.addEventListener('mousedown', this.backdropMouseDownHandler, { capture: true });

    contentEl.createEl('h2', { text: t.diffModal.title });

    if (this.items.length === 0) {
      contentEl.createEl('p', { text: t.diffModal.noIssues, cls: 'emily-option-desc' });
      const closeBtn = contentEl.createEl('button', { text: t.common.dismiss, cls: 'emily-btn-primary' });
      closeBtn.addEventListener('click', () => {
        this.hasApplied = true;
        this.onCancelCallback = undefined;
        if (this.onApplyCallback) {
          this.onApplyCallback([]);
          this.onApplyCallback = undefined;
        }
        this.close();
      });
      return;
    }

    const summaryEl = contentEl.createDiv({ cls: 'emily-diff-summary' });
    if (this.selectionRange) {
      const scopeBadge = summaryEl.createSpan({ cls: 'emily-badge is-selection mr-2' });
      scopeBadge.setText(t.scopes.selection);
      summaryEl.createSpan({
        text: t.diffModal.summarySelection
          .replace('{count}', this.items.length.toString())
          .replace('{chars}', this.selectionRange.originalText.length.toLocaleString())
      });
    } else {
      const scopeBadge = summaryEl.createSpan({ cls: 'emily-badge is-all mr-2' });
      scopeBadge.setText(t.scopes.all);
      summaryEl.createSpan({ text: t.diffModal.summary.replace('{count}', this.items.length.toString()) });
    }

    const listEl = contentEl.createDiv({ cls: 'emily-diff-items-list' });

    this.items.forEach((item, index) => {
      const card = listEl.createDiv({ cls: 'emily-diff-card' });

      const header = card.createDiv({ cls: 'emily-diff-header' });
      const leftHead = header.createDiv({ cls: 'flex items-center gap-2' });
      
      const checkbox = leftHead.createEl('input', { type: 'checkbox' });
      checkbox.checked = item.approved ?? true;
      checkbox.addEventListener('change', (e) => {
        item.approved = (e.target as HTMLInputElement).checked;
      });

      const catName = item.category === 'spelling' ? t.sidebar.spelling : (item.category === 'grammar' ? t.sidebar.grammar : (item.category === 'tone' ? t.diffModal.toneCategory : (item.category === 'timestamp' ? t.sidebar.timestamp : (item.category === 'bold_format' ? t.sidebar.boldFormatCategory : item.category))));
      leftHead.createSpan({ text: `#${index + 1} [${catName}]`, cls: 'emily-badge' });

      const content = card.createDiv({ cls: 'emily-diff-content' });
      if (item.original) {
        content.createSpan({ text: item.original, cls: 'emily-diff-original' });
        content.createSpan({ text: ' ➔ ' });
      }
      content.createSpan({ text: item.replacement, cls: 'emily-diff-replacement' });

      if (item.explanation) {
        card.createDiv({ text: item.explanation, cls: 'emily-diff-explanation' });
      }
    });

    const footer = contentEl.createDiv({ cls: 'emily-diff-footer' });

    const applySelectedBtn = footer.createEl('button', { text: t.diffModal.applySelected, cls: 'emily-btn-secondary' });
    applySelectedBtn.addEventListener('click', () => {
      this.applyChanges(false);
    });

    const applyAllBtn = footer.createEl('button', { text: t.diffModal.applyAll, cls: 'emily-btn-primary' });
    applyAllBtn.addEventListener('click', () => {
      this.applyChanges(true);
    });

    const cancelBtn = footer.createEl('button', {
      text: t.common.cancel,
      cls: 'emily-btn-secondary'
    });
    cancelBtn.addEventListener('click', () => {
      this.cancelModal();
    });
  }

  private shakeModal() {
    this.modalEl.classList.remove('emily-modal-shake');
    void this.modalEl.offsetWidth;
    this.modalEl.classList.add('emily-modal-shake');
    window.setTimeout(() => {
      this.modalEl.classList.remove('emily-modal-shake');
    }, 400);
  }

  private cancelModal() {
    this.hasApplied = false;
    for (const item of this.items) {
      item.approved = false;
    }
    this.close();
  }

  private applyChanges(all: boolean) {
    const appliedItems: ProofreadDiffItem[] = [];
    const t = getTranslation(this.displayLang);

    if (this.selectionRange) {
      // 1. Selection Scope: Apply only within the selected range
      // (#41) 적용 시점 좌표 검증: LLM 실행 중 문서가 변경되어 좌표 텍스트가
      // 원본과 달라지면 텍스트 검색으로 좌표를 재탐색하고, 원본을 찾지 못하면
      // 적용을 중단해 실행 중 사용자 편집의 무음 유실을 방지한다.
      const resolved = resolveEditorRange(this.editor.getValue(), this.selectionRange);
      if (!resolved) {
        new Notice(t.diffModal.rangeConflictNotice, 5000);
        return;
      }
      let targetText = this.selectionRange.originalText;

      for (const item of this.items) {
        if (all || item.approved !== false) {
          if (item.id === 'timestamp_clean_auto') {
            targetText = MarkdownFormatter.cleanScriptTimestamps(targetText);
            appliedItems.push(item);
          } else if (item.original && targetText.includes(item.original)) {
            targetText = MarkdownFormatter.replaceTextInDoc(targetText, item.original, item.replacement);
            appliedItems.push(item);
          }
        }
      }

      // If format stripping was also requested, apply it directly to the selection
      if (this.formatStripOptions && (
        this.formatStripOptions.stripBold ||
        this.formatStripOptions.stripItalic ||
        this.formatStripOptions.stripStrikethrough ||
        this.formatStripOptions.stripHighlight
      )) {
        targetText = MarkdownFormatter.stripMarkdownDecorations(targetText, this.formatStripOptions);
      }

      this.editor.replaceRange(targetText, resolved.from, resolved.to);
    } else {
      // 2. Entire Document Scope
      let doc = this.editor.getValue();

      for (const item of this.items) {
        if (all || item.approved !== false) {
          if (item.id === 'timestamp_clean_auto') {
            doc = MarkdownFormatter.cleanScriptTimestamps(doc);
            appliedItems.push(item);
          } else if (item.original && doc.includes(item.original)) {
            doc = MarkdownFormatter.replaceTextInDoc(doc, item.original, item.replacement);
            appliedItems.push(item);
          }
        }
      }

      // If format stripping was also requested, apply it directly to the document
      if (this.formatStripOptions && (
        this.formatStripOptions.stripBold ||
        this.formatStripOptions.stripItalic ||
        this.formatStripOptions.stripStrikethrough ||
        this.formatStripOptions.stripHighlight
      )) {
        doc = MarkdownFormatter.stripMarkdownDecorations(doc, this.formatStripOptions);
      }

      this.editor.setValue(doc);
    }

    this.hasApplied = true;
    this.onCancelCallback = undefined;
    const noticeText = this.selectionRange
      ? t.diffModal.appliedSelectionNotice.replace('{count}', appliedItems.length.toString())
      : t.diffModal.appliedNotice.replace('{count}', appliedItems.length.toString());
    new Notice(noticeText);
    if (this.onApplyCallback) {
      this.onApplyCallback(appliedItems);
      this.onApplyCallback = undefined;
    }
    this.close();
  }

  onClose() {
    if (this.backdropClickHandler) {
      this.containerEl.removeEventListener('click', this.backdropClickHandler, { capture: true });
      this.backdropClickHandler = undefined;
    }
    if (this.backdropMouseDownHandler) {
      this.containerEl.removeEventListener('mousedown', this.backdropMouseDownHandler, { capture: true });
      this.backdropMouseDownHandler = undefined;
    }
    const { contentEl } = this;
    contentEl.empty();
    if (!this.hasApplied && this.onCancelCallback) {
      const cb = this.onCancelCallback;
      this.onCancelCallback = undefined;
      cb();
    }
  }
}
