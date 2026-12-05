import { useState, useCallback, useRef, useEffect } from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { X, ArrowSquareOut, FileText, WarningCircle } from '@phosphor-icons/react';
import { motion } from 'framer-motion';
import useBodyScrollLock from '@/hooks/useBodyScrollLock';

export const MIN_PREVIEW_LOADING_MS = 500;

const IMAGE_EXT = /\.(png|jpe?g|gif|webp|bmp|svg|avif)$/i;
const PDF_EXT = /\.pdf$/i;

export function detectDocumentKind(filePath = '', url = '') {
  const candidate = (filePath || url || '').split('?')[0].split('#')[0];
  if (IMAGE_EXT.test(candidate)) return 'image';
  if (PDF_EXT.test(candidate)) return 'pdf';
  return 'other';
}

export function useDocumentPreview(resolveUrl, { onError } = {}) {
  const [preview, setPreview] = useState({
    isOpen: false,
    title: '',
    filePath: '',
    url: null,
    loading: false,
    error: null,
  });
  const reqIdRef = useRef(0);
  const resolveRef = useRef(resolveUrl);
  resolveRef.current = resolveUrl;
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;

  const openDocument = useCallback(async (filePath, title = '') => {
    const reqId = ++reqIdRef.current;
    setPreview({
      isOpen: true,
      title: title || '',
      filePath: filePath || '',
      url: null,
      loading: true,
      error: null,
    });

    const minDelay = new Promise((resolve) => setTimeout(resolve, MIN_PREVIEW_LOADING_MS));
    try {
      const [url] = await Promise.all([resolveRef.current(filePath), minDelay]);
      if (reqId !== reqIdRef.current) return;
      if (!url) {
        const message = onErrorRef.current?.(null) || 'Could not open this document right now.';
        setPreview((prev) => ({ ...prev, loading: false, error: message }));
        return;
      }
      setPreview((prev) => ({ ...prev, url, loading: false, error: null }));
    } catch (err) {
      await minDelay;
      if (reqId !== reqIdRef.current) return;
      const message = onErrorRef.current?.(err) || err?.message || 'Could not open this document right now.';
      setPreview((prev) => ({ ...prev, loading: false, error: message }));
    }
  }, []);

  const closeDocument = useCallback(() => {
    reqIdRef.current += 1;
    setPreview((prev) => ({ ...prev, isOpen: false, loading: false }));
  }, []);

  return { preview, openDocument, closeDocument };
}

const DocumentPreviewModal = ({
  isOpen,
  onClose,
  title = '',
  filePath = '',
  url = null,
  loading = false,
  error = null,
}) => {
  const [imgFailed, setImgFailed] = useState(false);

  useBodyScrollLock(isOpen);

  useEffect(() => {
    setImgFailed(false);
  }, [url, filePath]);

  if (!isOpen) return null;

  const displayTitle =
    title || (filePath ? filePath.split('/').pop() : '') || 'Document';
  const kind = detectDocumentKind(filePath, url);

  return (
    <DialogPrimitive.Root open={isOpen} onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay asChild>
          <motion.div
            className="fixed inset-0 bg-slate-950/75 backdrop-blur-sm z-overlay"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            onClick={onClose}
          />
        </DialogPrimitive.Overlay>

        <DialogPrimitive.Content asChild aria-modal="true">
          <motion.div
            initial={{ opacity: 0, scale: 0.97 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.2, ease: [0.32, 0.72, 0, 1] }}
            onClick={onClose}
            className="fixed inset-0 z-overlay flex items-end sm:items-center justify-center p-0 sm:p-5 overflow-hidden"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="relative w-full max-w-4xl h-[90dvh] sm:h-[85dvh] max-h-[90dvh] sm:max-h-[85dvh] neu-flat rounded-t-[2rem] sm:rounded-[2rem] flex flex-col overflow-hidden border-t sm:border border-white/70 dark:border-white/10 shadow-2xl pointer-events-auto bg-surface-shell"
            >
              {/* Header */}
              <div className="px-4 sm:px-6 py-3.5 border-b border-slate-200/80 dark:border-white/10 flex items-center justify-between gap-3 shrink-0 bg-surface-shell">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="neu-flat-sm w-10 h-10 rounded-xl flex items-center justify-center text-link shrink-0">
                    <FileText className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <DialogPrimitive.Title className="font-display font-extrabold text-sm sm:text-base text-slate-900 dark:text-white truncate">
                      {displayTitle}
                    </DialogPrimitive.Title>
                    <DialogPrimitive.Description className="sr-only">
                      Document preview
                    </DialogPrimitive.Description>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {url && !loading && !error && (
                    <a
                      href={url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="neu-btn min-h-[2.75rem] px-3 rounded-xl inline-flex items-center gap-1.5 text-xs font-bold text-link hover:text-primary transition-colors"
                      title="Open in new tab"
                    >
                      <ArrowSquareOut className="w-4 h-4" />
                      <span className="hidden sm:inline">Open in new tab</span>
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={onClose}
                    aria-label="Close document preview"
                    className="neu-btn w-11 h-11 min-w-[2.75rem] min-h-[2.75rem] rounded-xl flex items-center justify-center text-tertiary hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>
              </div>

              {/* Body */}
              <div className="flex-1 min-h-0 p-4 sm:p-5 overflow-auto flex items-center justify-center">
                {loading ? (
                  <div
                    role="status"
                    aria-live="polite"
                    className="w-full h-full flex flex-col items-center justify-center gap-4 p-6"
                  >
                    <div className="w-full max-w-2xl h-full max-h-[28rem] neu-inset rounded-2xl p-6 flex flex-col justify-between animate-pulse">
                      <div className="space-y-3">
                        <div className="h-5 w-1/3 bg-slate-200 dark:bg-slate-700 rounded-lg" />
                        <div className="h-3 w-2/3 bg-slate-200 dark:bg-slate-700 rounded-lg" />
                      </div>
                      <div className="flex-1 my-5 rounded-xl bg-slate-200/80 dark:bg-slate-700/60" />
                      <div className="flex justify-between gap-4">
                        <div className="h-3 w-1/4 bg-slate-200 dark:bg-slate-700 rounded-lg" />
                        <div className="h-3 w-1/5 bg-slate-200 dark:bg-slate-700 rounded-lg" />
                      </div>
                    </div>
                    <p className="text-xs font-bold text-tertiary">Loading document...</p>
                  </div>
                ) : error ? (
                  <div className="neu-inset p-8 rounded-2xl text-center max-w-md space-y-2">
                    <WarningCircle className="w-8 h-8 text-warning mx-auto" />
                    <p className="font-bold text-sm text-slate-800 dark:text-slate-100">{error}</p>
                  </div>
                ) : url && kind === 'image' && !imgFailed ? (
                  <div className="w-full h-full neu-inset rounded-2xl p-3 flex items-center justify-center overflow-auto">
                    <img
                      src={url}
                      alt={displayTitle}
                      onError={() => setImgFailed(true)}
                      className="max-h-full max-w-full object-contain rounded-xl"
                    />
                  </div>
                ) : url && kind === 'pdf' ? (
                  <iframe
                    src={url}
                    title={displayTitle}
                    className="w-full h-full rounded-2xl border border-slate-200/60 dark:border-white/10 bg-white"
                  />
                ) : url ? (
                  <div className="neu-inset p-8 rounded-2xl text-center max-w-md space-y-4">
                    <div className="neu-flat-sm w-12 h-12 rounded-2xl flex items-center justify-center text-link mx-auto">
                      <FileText className="w-6 h-6" />
                    </div>
                    <div className="space-y-1">
                      <p className="font-bold text-sm text-slate-800 dark:text-slate-100 break-words">
                        {displayTitle}
                      </p>
                      <p className="text-xs text-tertiary">
                        Inline preview is not available for this file type.
                      </p>
                    </div>
                    <a
                      href={url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="neu-btn min-h-[2.75rem] px-4 py-2 rounded-xl inline-flex items-center gap-2 text-xs font-bold text-link hover:text-primary transition-colors"
                    >
                      <ArrowSquareOut className="w-4 h-4" />
                      <span>Open in new tab</span>
                    </a>
                  </div>
                ) : null}
              </div>
            </div>
          </motion.div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
};

export default DocumentPreviewModal;
