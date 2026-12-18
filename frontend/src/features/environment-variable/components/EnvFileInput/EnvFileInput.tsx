'use client';

import { useRef, useState, type DragEvent, type ReactNode } from 'react';
import { ClipboardPaste, Upload } from 'lucide-react';
import { useT } from '@/i18n';
import styles from './EnvFileInput.module.scss';

type SourceMode = 'paste' | 'file';

const EXAMPLE_LINES = ['DATABASE_URL=postgres://…', 'LOG_LEVEL=info'];

const SOURCE_MODES: { value: SourceMode; icon: ReactNode }[] = [
  { value: 'paste', icon: <ClipboardPaste size={13} /> },
  { value: 'file', icon: <Upload size={13} /> },
];

interface EnvFileInputProps {
  value: string;
  onChange: (value: string) => void;
  onFileLoaded?: (fileName: string) => void;
}

const highlight = (text: string): ReactNode[] =>
  text.split('\n').map((line, index) => {
    const trimmed = line.trimStart();
    const separator = line.indexOf('=');

    if (!trimmed || trimmed.startsWith('#')) {
      return (
        <span key={index} className={styles.comment}>
          {line}
          {'\n'}
        </span>
      );
    }

    if (separator <= 0) {
      return (
        <span key={index}>
          {line}
          {'\n'}
        </span>
      );
    }

    return (
      <span key={index}>
        <span className={styles.tokenKey}>{line.slice(0, separator)}</span>
        <span className={styles.tokenOperator}>=</span>
        <span className={styles.tokenValue}>{line.slice(separator + 1)}</span>
        {'\n'}
      </span>
    );
  });

export default function EnvFileInput({
  value,
  onChange,
  onFileLoaded,
}: EnvFileInputProps) {
  const t = useT('variables');
  const placeholderLines = [t('file.placeholder'), ...EXAMPLE_LINES];
  const [mode, setMode] = useState<SourceMode>('paste');
  const [isDropTarget, setIsDropTarget] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const gutterRef = useRef<HTMLDivElement>(null);
  const highlightRef = useRef<HTMLPreElement>(null);

  const loadFile = async (file: File) => {
    const text = await file.text();
    onChange(value.trim() ? `${value.replace(/\s*$/, '')}\n${text}` : text);
    onFileLoaded?.(file.name);
    setMode('paste');
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsDropTarget(false);
    const file = event.dataTransfer.files[0];
    if (file) void loadFile(file);
  };

  const lineCount = value ? value.split('\n').length : placeholderLines.length;

  return (
    <section className={styles.panel}>
      <div className={styles.panelHeader}>
        <div className={styles.segmented} role="group" aria-label={t('file.source')}>
          {SOURCE_MODES.map((option) => (
            <button
              key={option.value}
              type="button"
              className={`${styles.segment} ${mode === option.value ? styles.segmentActive : ''}`}
              aria-pressed={mode === option.value}
              onClick={() => setMode(option.value)}
            >
              {option.icon}
              {t(`file.${option.value}`)}
            </button>
          ))}
        </div>
      </div>

      {mode === 'paste' ? (
        <div
          className={`${styles.editor} ${isDropTarget ? styles.dropTarget : ''}`}
          onDragOver={(event) => {
            event.preventDefault();
            setIsDropTarget(true);
          }}
          onDragLeave={() => setIsDropTarget(false)}
          onDrop={handleDrop}
        >
          <div ref={gutterRef} className={styles.gutter} aria-hidden="true">
            {Array.from({ length: lineCount }, (_, index) => (
              <span key={index}>{index + 1}</span>
            ))}
          </div>

          <div className={styles.code}>
            <pre
              ref={highlightRef}
              className={styles.highlight}
              aria-hidden="true"
            >
              {value ? (
                highlight(value)
              ) : (
                <span className={styles.comment}>
                  {placeholderLines.join('\n')}
                </span>
              )}
              {'\n'}
            </pre>
            <textarea
              className={styles.textarea}
              value={value}
              spellCheck={false}
              aria-label={t('file.contents')}
              onChange={(event) => onChange(event.target.value)}
              onScroll={(event) => {
                const { scrollTop, scrollLeft } = event.currentTarget;
                if (gutterRef.current) gutterRef.current.scrollTop = scrollTop;
                if (highlightRef.current) {
                  highlightRef.current.scrollTop = scrollTop;
                  highlightRef.current.scrollLeft = scrollLeft;
                }
              }}
            />
          </div>
        </div>
      ) : (
        <div
          className={`${styles.dropZone} ${isDropTarget ? styles.dropTarget : ''}`}
          onDragOver={(event) => {
            event.preventDefault();
            setIsDropTarget(true);
          }}
          onDragLeave={() => setIsDropTarget(false)}
          onDrop={handleDrop}
        >
          <Upload size={22} className={styles.dropZoneIcon} />
          <p className={styles.dropZoneTitle}>{t('file.drop')}</p>
          <button
            type="button"
            className="secondary-button small-button"
            onClick={() => fileInputRef.current?.click()}
          >
            {t('file.choose')}
          </button>
          <p className={styles.dropZoneHint}>
            {t('file.hint')}
          </p>
        </div>
      )}

      <input
        ref={fileInputRef}
        type="file"
        className={styles.hiddenFileInput}
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) void loadFile(file);
          event.target.value = '';
        }}
      />
    </section>
  );
}
