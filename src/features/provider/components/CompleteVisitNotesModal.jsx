import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { motion, MotionConfig } from 'framer-motion';
import toast from 'react-hot-toast';
import { SERVICE_CATEGORIES } from '@/config/constants';
import { useAuth } from '@/contexts/AuthContext';
import { useLanguage } from '@/contexts/LanguageContext';
import useBodyScrollLock from '@/hooks/useBodyScrollLock';
import useBottomDrawerDrag from '@/hooks/useBottomDrawerDrag';
import { getFriendlyErrorMessage, isSlotConflictError } from '@/lib/errorMessages';
import { parseLocalDate } from '@/lib/localDate';
import { supabase } from '@/lib/supabase';
import { fetchConsentGrant } from '../lib/consent';

const MAX_ATTACHMENT_BYTES = 2 * 1024 * 1024;

const EMPTY_FORM = {
  bp: '',
  temp: '',
  hr: '',
  rr: '',
  spo2: '',
  pain: '',
  services: [],
  text: '',
  file: null,
};

function buildServiceOptions(bookedService) {
  const seen = new Set();
  const list = [];
  const add = (name) => {
    const trimmed = typeof name === 'string' ? name.trim() : '';
    if (!trimmed) return;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    list.push(trimmed);
  };
  add(bookedService);
  SERVICE_CATEGORIES.forEach(add);
  return list;
}

const CompleteVisitNotesModal = ({
  isOpen,
  onClose,
  visit,
  onCompleted,
  triggerRef = null,
}) => {
  const { user } = useAuth();
  const { t, language, formatDate, translateService } = useLanguage();
  const fileInputRef = useRef(null);
  const assessmentRef = useRef(null);
  const painRef = useRef(null);
  const uploadedPathRef = useRef(null);
  const noteSavedRef = useRef(false);
  const requestSeqRef = useRef(0);

  const [loadingContext, setLoadingContext] = useState(true);
  const [accessError, setAccessError] = useState(false);
  const [historyLoadError, setHistoryLoadError] = useState(false);
  const [canWriteNotes, setCanWriteNotes] = useState(false);
  const [canViewHistory, setCanViewHistory] = useState(false);
  const [medicalHistory, setMedicalHistory] = useState(null);

  const [form, setForm] = useState(EMPTY_FORM);
  const [painError, setPainError] = useState('');
  const [assessmentError, setAssessmentError] = useState('');
  const [submitError, setSubmitError] = useState('');
  const [noteSaved, setNoteSaved] = useState(false);
  const [submittingPhase, setSubmittingPhase] = useState(null); // null | 'saving_note' | 'completing'

  const busy = submittingPhase !== null;
  const serviceOptions = useMemo(
    () => buildServiceOptions(visit?.service),
    [visit?.service]
  );

  const safeClose = useCallback(() => {
    if (busy) return;
    onClose?.();
  }, [busy, onClose]);

  useBodyScrollLock(Boolean(isOpen && visit));
  const { drawerMotionProps, dragHandleProps } = useBottomDrawerDrag({ onClose: safeClose });

  const loadPatientContext = useCallback(async () => {
    const seq = ++requestSeqRef.current;

    if (!visit?.patientId || !user?.id) {
      setCanWriteNotes(false);
      setCanViewHistory(false);
      setMedicalHistory(null);
      setHistoryLoadError(false);
      setAccessError(true);
      setLoadingContext(false);
      return;
    }

    setLoadingContext(true);
    setAccessError(false);
    setHistoryLoadError(false);
    setMedicalHistory(null);

    try {
      const grant = await fetchConsentGrant(visit.patientId, user.id);
      if (seq !== requestSeqRef.current) return;

      const perms = grant?.permissions || {};
      const notesAllowed = Boolean(grant && perms.visit_notes === true);
      const historyAllowed = Boolean(grant && perms.medical_history === true);

      setCanWriteNotes(notesAllowed);
      setCanViewHistory(historyAllowed);

      if (historyAllowed) {
        const { data: histRows, error: histError } = await supabase
          .from('medical_histories')
          .select('allergies, chronic_conditions')
          .eq('patient_id', visit.patientId)
          .limit(1);
        if (seq !== requestSeqRef.current) return;

        if (histError) {
          setHistoryLoadError(true);
          setMedicalHistory(null);
        } else {
          setMedicalHistory(histRows?.[0] || { allergies: '', chronic_conditions: '' });
        }
      }
    } catch (err) {
      if (seq !== requestSeqRef.current) return;
      console.warn('Could not load patient consent context:', err?.message || err);
      setCanWriteNotes(false);
      setCanViewHistory(false);
      setMedicalHistory(null);
      setHistoryLoadError(false);
      setAccessError(true);
    } finally {
      if (seq === requestSeqRef.current) {
        setLoadingContext(false);
      }
    }
  }, [visit?.patientId, user?.id]);

  // Reset all modal state whenever opened or switched to a different visit
  useEffect(() => {
    if (!isOpen || !visit?.id) {
      requestSeqRef.current += 1;
      return;
    }

    const initialServices = visit.service && visit.service.trim() ? [visit.service.trim()] : [];
    setForm({ ...EMPTY_FORM, services: initialServices });
    setPainError('');
    setAssessmentError('');
    setSubmitError('');
    setNoteSaved(false);
    setSubmittingPhase(null);
    noteSavedRef.current = false;
    uploadedPathRef.current = null;
    if (fileInputRef.current) fileInputRef.current.value = '';

    loadPatientContext();
  }, [isOpen, visit?.id, visit?.service, loadPatientContext]);

  const toggleService = (service) => {
    setForm((prev) => {
      const exists = prev.services.includes(service);
      return {
        ...prev,
        services: exists
          ? prev.services.filter((item) => item !== service)
          : [...prev.services, service],
      };
    });
  };

  const handleFileChange = (event) => {
    const file = event.target.files?.[0] || null;
    if (file && file.size > MAX_ATTACHMENT_BYTES) {
      toast.error(t('provider.completeVisit.fileTooLarge'));
      if (fileInputRef.current) fileInputRef.current.value = '';
      else event.target.value = '';
      return;
    }
    uploadedPathRef.current = null;
    setForm((prev) => ({ ...prev, file }));
  };

  const handleRemoveFile = () => {
    uploadedPathRef.current = null;
    setForm((prev) => ({ ...prev, file: null }));
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const completeVisitStatus = async (usedNote) => {
    setSubmittingPhase('completing');
    const { data: updated, error: updateError } = await supabase
      .from('requests')
      .update({ status: 'Completed' })
      .eq('id', visit.id)
      .eq('status', visit.status)
      .select('id');

    if (updateError) {
      if (isSlotConflictError(updateError) || updateError.code === '23505') {
        setSubmitError(t('provider.requests.slotConflict'));
        return;
      }
      if (usedNote && noteSavedRef.current) {
        setSubmitError(t('provider.completeVisit.noteSavedStatusFailed'));
      } else {
        setSubmitError(
          getFriendlyErrorMessage(updateError, {
            lang: language,
            context: 'booking',
            fallbackKey: 'provider.requests.visitStatusUpdateFailed',
          })
        );
      }
      return;
    }

    if (!updated?.length) {
      setSubmitError(t('provider.completeVisit.statusChangedElsewhere'));
      return;
    }

    toast.success(
      usedNote
        ? t('provider.completeVisit.completedToast')
        : t('provider.completeVisit.completedWithoutNoteToast')
    );
    onCompleted?.(visit.id);
    onClose?.();
  };

  const handleSubmit = async (event) => {
    event?.preventDefault();
    if (!visit || !user?.id || busy) return;

    setSubmitError('');

    // Consent revoked / unavailable path: close visit without writing visit_notes
    if (!canWriteNotes) {
      try {
        await completeVisitStatus(false);
      } catch (err) {
        setSubmitError(
          getFriendlyErrorMessage(err, {
            lang: language,
            context: 'booking',
            fallbackKey: 'provider.requests.visitStatusUpdateFailed',
          })
        );
      } finally {
        setSubmittingPhase(null);
      }
      return;
    }

    // Validate pain score (0-10) and required assessment notes unless the note was already saved
    if (!noteSavedRef.current) {
      const trimmedPain = String(form.pain ?? '').trim();
      if (trimmedPain !== '') {
        const parsed = Number(trimmedPain);
        if (!/^\d+$/.test(trimmedPain) || !Number.isInteger(parsed) || parsed < 0 || parsed > 10) {
          setPainError(t('provider.completeVisit.painRangeError'));
          painRef.current?.focus();
          return;
        }
      }
      setPainError('');

      if (!form.text.trim()) {
        setAssessmentError(t('provider.completeVisit.assessmentRequiredError'));
        assessmentRef.current?.focus();
        return;
      }
      setAssessmentError('');
    }

    try {
      if (!noteSavedRef.current) {
        setSubmittingPhase('saving_note');

        let attachmentUrl = uploadedPathRef.current;
        if (form.file && !attachmentUrl) {
          const ext = form.file.name.includes('.') ? form.file.name.split('.').pop() : 'bin';
          const uniqueToken =
            typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
              ? crypto.randomUUID()
              : `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
          const filePath = `provider_notes/${user.id}_${uniqueToken}.${ext}`;

          const { error: uploadError } = await supabase.storage
            .from('medical_documents')
            .upload(filePath, form.file);

          if (uploadError) throw uploadError;
          attachmentUrl = filePath;
          uploadedPathRef.current = filePath;
        }

        const trimmedPain = String(form.pain ?? '').trim();
        const parsedPain = trimmedPain === '' ? null : parseInt(trimmedPain, 10);
        const { error: insertError } = await supabase.from('visit_notes').insert([
          {
            patient_id: visit.patientId,
            provider_id: user.id,
            vitals_bp: form.bp.trim(),
            vitals_temp: form.temp.trim(),
            vitals_hr: form.hr.trim(),
            vitals_rr: form.rr.trim(),
            vitals_spo2: form.spo2.trim(),
            pain_scale: parsedPain,
            services_rendered: form.services.join(', '),
            notes: form.text.trim(),
            attachment_url: attachmentUrl,
          },
        ]);

        if (insertError) throw insertError;

        noteSavedRef.current = true;
        setNoteSaved(true);
      }

      await completeVisitStatus(true);
    } catch (err) {
      console.error('Error completing visit with clinical notes:', err);
      if (noteSavedRef.current) {
        setSubmitError(t('provider.completeVisit.noteSavedStatusFailed'));
      } else {
        setSubmitError(
          getFriendlyErrorMessage(err, {
            lang: language,
            context: 'records',
            fallbackKey: 'provider.completeVisit.saveFailed',
          })
        );
      }
    } finally {
      setSubmittingPhase(null);
    }
  };

  if (!isOpen || !visit) return null;

  const parsedDate = parseLocalDate(visit.rawDate);
  const dateLabel = parsedDate
    ? formatDate(parsedDate, { month: 'short', day: 'numeric', year: 'numeric' })
    : '';
  const serviceLabel = visit.service ? translateService(visit.service) : '';
  const subtitle =
    dateLabel && visit.timeLabel
      ? t('provider.completeVisit.subtitleWithDate', {
          patient: visit.patientName,
          service: serviceLabel,
          date: dateLabel,
          time: visit.timeLabel,
        })
      : t('provider.completeVisit.subtitleNoDate', {
          patient: visit.patientName,
          service: serviceLabel,
        });

  const allergiesText = medicalHistory?.allergies?.trim();
  const conditionsText = medicalHistory?.chronic_conditions?.trim();

  const primaryLabel =
    submittingPhase === 'saving_note'
      ? t('provider.completeVisit.savingNote')
      : submittingPhase === 'completing'
        ? t('provider.completeVisit.completingVisit')
        : noteSaved
          ? t('provider.completeVisit.retryCompleteBtn')
          : !canWriteNotes
            ? t('provider.completeVisit.completeWithoutNoteBtn')
            : t('provider.completeVisit.submitBtn');

  return (
    <MotionConfig reducedMotion="user">
      <DialogPrimitive.Root
        open={isOpen}
        onOpenChange={(open) => {
          if (!open) safeClose();
        }}
      >
        <DialogPrimitive.Portal>
          <DialogPrimitive.Overlay asChild>
            <motion.div
              className="fixed inset-0 bg-slate-950/70 backdrop-blur-[2px] z-overlay"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              onClick={safeClose}
            />
          </DialogPrimitive.Overlay>

          <DialogPrimitive.Content
            asChild
            aria-modal="true"
            onEscapeKeyDown={(event) => {
              if (busy) event.preventDefault();
            }}
            onCloseAutoFocus={(event) => {
              if (!triggerRef?.current) return;
              event.preventDefault();
              triggerRef.current.focus();
            }}
          >
            <motion.div
              initial={{ opacity: 0, y: 24 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.22, ease: [0.32, 0.72, 0, 1] }}
              onClick={safeClose}
              className="fixed inset-0 z-overlay flex items-end sm:items-center justify-center p-0 sm:p-5 overflow-hidden"
            >
              <motion.div
                onClick={(event) => event.stopPropagation()}
                className="relative w-full sm:max-w-2xl max-h-[92dvh] sm:max-h-[88dvh] neu-flat rounded-t-[2rem] sm:rounded-[2rem] flex flex-col overflow-hidden border-t sm:border border-surface-border/80 dark:border-white/10 shadow-2xl pointer-events-auto bg-surface-shell select-text overscroll-contain"
                {...drawerMotionProps}
              >
                {/* Sticky Header — intentionally no X button and no icons */}
                <header
                  className="bg-surface-shell border-b border-surface-border/70 dark:border-white/10 shrink-0 px-5 sm:px-6 pt-3 sm:pt-5 pb-4 cursor-grab sm:cursor-auto active:cursor-grabbing sm:active:cursor-auto"
                  {...dragHandleProps}
                >
                  <div
                    className="mx-auto mb-3 h-1.5 w-11 rounded-full bg-slate-300/90 dark:bg-slate-600/80 sm:hidden"
                    aria-hidden="true"
                  />
                  <DialogPrimitive.Title asChild>
                    <h2 className="font-display font-extrabold text-lg sm:text-xl tracking-tight text-txt-primary dark:text-txt-darkPrimary">
                      {t('provider.completeVisit.title')}
                    </h2>
                  </DialogPrimitive.Title>
                  <DialogPrimitive.Description className="text-sm text-tertiary mt-1 tabular-nums">
                    {subtitle}
                  </DialogPrimitive.Description>
                </header>

                {/* Single Scroll Container */}
                <form
                  id="complete-visit-notes-form"
                  onSubmit={handleSubmit}
                  noValidate
                  className="flex-1 flex flex-col min-h-0"
                >
                  <div
                    className="flex-1 overflow-y-auto overscroll-contain px-5 sm:px-6 py-5 space-y-6"
                    style={{ WebkitOverflowScrolling: 'touch' }}
                  >
                    {loadingContext ? (
                      <div
                        className="space-y-4"
                        role="status"
                        aria-live="polite"
                        aria-label={t('provider.completeVisit.loadingContext')}
                      >
                        <div className="h-16 rounded-2xl bg-surface-subtle/80 dark:bg-surface-darkAlt/80 animate-pulse" />
                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                          <div className="h-14 rounded-xl bg-surface-subtle/80 dark:bg-surface-darkAlt/80 animate-pulse" />
                          <div className="h-14 rounded-xl bg-surface-subtle/80 dark:bg-surface-darkAlt/80 animate-pulse" />
                          <div className="h-14 rounded-xl bg-surface-subtle/80 dark:bg-surface-darkAlt/80 animate-pulse" />
                        </div>
                        <div className="h-28 rounded-2xl bg-surface-subtle/80 dark:bg-surface-darkAlt/80 animate-pulse" />
                      </div>
                    ) : accessError ? (
                      <div
                        role="alert"
                        className="rounded-2xl border border-warning/35 dark:border-warning-dark/35 bg-warning-soft/45 dark:bg-warning-darkSoft/35 p-5 space-y-3"
                      >
                        <h3 className="font-display font-bold text-base text-txt-primary dark:text-txt-darkPrimary">
                          {t('provider.completeVisit.loadErrorTitle')}
                        </h3>
                        <p className="text-sm text-txt-secondary dark:text-txt-darkSecondary leading-relaxed">
                          {t('provider.completeVisit.loadErrorBody')}
                        </p>
                        <button
                          type="button"
                          onClick={loadPatientContext}
                          className="neu-btn min-h-[2.75rem] px-4 py-2 rounded-2xl text-sm font-bold text-txt-primary dark:text-txt-darkPrimary cursor-pointer"
                        >
                          {t('provider.completeVisit.retryLoadBtn')}
                        </button>
                      </div>
                    ) : (
                      <>
                        {/* Consented Medical Context Snapshot */}
                        <section aria-labelledby="complete-visit-context-heading">
                          <div
                            className={`rounded-2xl border p-4 space-y-2 ${
                              canViewHistory && allergiesText
                                ? 'border-danger/30 dark:border-danger-dark/30 bg-danger-soft/40 dark:bg-danger-darkSoft/30'
                                : 'border-surface-border/80 dark:border-white/10 bg-surface-subtle/60 dark:bg-surface-darkAlt/60'
                            }`}
                          >
                            <h3
                              id="complete-visit-context-heading"
                              className="text-xs font-extrabold uppercase tracking-wider text-tertiary"
                            >
                              {t('provider.completeVisit.medicalContextHeading')}
                            </h3>

                            {canViewHistory ? (
                              historyLoadError ? (
                                <div role="alert" className="flex flex-wrap items-center justify-between gap-2 text-sm">
                                  <p className="font-semibold text-warning dark:text-warning-dark">
                                    {t('provider.completeVisit.historyLoadError')}
                                  </p>
                                  <button
                                    type="button"
                                    onClick={loadPatientContext}
                                    className="neu-btn min-h-[2.75rem] px-3.5 py-2 rounded-xl text-xs font-bold text-txt-primary dark:text-txt-darkPrimary cursor-pointer shrink-0"
                                  >
                                    {t('provider.completeVisit.retryLoadBtn')}
                                  </button>
                                </div>
                              ) : (
                                <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
                                  <div>
                                    <dt className="text-xs font-bold text-danger dark:text-danger-dark">
                                      {t('provider.completeVisit.allergiesLabel')}
                                    </dt>
                                    <dd className="text-sm font-semibold text-txt-primary dark:text-txt-darkPrimary mt-0.5">
                                      {allergiesText || t('provider.completeVisit.noneReported')}
                                    </dd>
                                  </div>
                                  <div>
                                    <dt className="text-xs font-bold text-tertiary">
                                      {t('provider.completeVisit.conditionsLabel')}
                                    </dt>
                                    <dd className="text-sm font-semibold text-txt-primary dark:text-txt-darkPrimary mt-0.5">
                                      {conditionsText || t('provider.completeVisit.noneReported')}
                                    </dd>
                                  </div>
                                </dl>
                              )
                            ) : (
                              <p className="text-sm text-tertiary">
                                {t('provider.completeVisit.historyRestricted')}
                              </p>
                            )}
                          </div>
                        </section>

                        {!canWriteNotes ? (
                          <section
                            role="status"
                            className="rounded-2xl border border-warning/35 dark:border-warning-dark/35 bg-warning-soft/45 dark:bg-warning-darkSoft/35 p-5 space-y-2"
                          >
                            <h3 className="font-display font-bold text-base text-txt-primary dark:text-txt-darkPrimary">
                              {t('provider.completeVisit.consentMissingTitle')}
                            </h3>
                            <p className="text-sm text-txt-secondary dark:text-txt-darkSecondary leading-relaxed">
                              {t('provider.completeVisit.consentMissingBody', {
                                patient: visit.patientName,
                              })}
                            </p>
                          </section>
                        ) : (
                          <>
                            {/* Vital Signs */}
                            <section
                              aria-labelledby="complete-visit-vitals-heading"
                              className="space-y-3"
                            >
                              <h3
                                id="complete-visit-vitals-heading"
                                className="font-display font-bold text-sm text-txt-primary dark:text-txt-darkPrimary"
                              >
                                {t('provider.completeVisit.vitalsHeading')}
                              </h3>
                              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                                <div>
                                  <label
                                    htmlFor="complete-visit-bp"
                                    className="block text-xs font-bold text-tertiary mb-1.5"
                                  >
                                    {t('provider.completeVisit.bpLabel')}
                                  </label>
                                  <input
                                    id="complete-visit-bp"
                                    type="text"
                                    inputMode="text"
                                    placeholder="120/80"
                                    disabled={busy || noteSaved}
                                    value={form.bp}
                                    onChange={(e) => setForm({ ...form, bp: e.target.value })}
                                    className="w-full min-h-[2.75rem] neu-inset rounded-xl px-3 py-2 text-sm font-semibold tabular-nums text-txt-primary dark:text-txt-darkPrimary placeholder:text-tertiary bg-transparent border border-surface-border/60 dark:border-white/10 disabled:opacity-60"
                                  />
                                </div>
                                <div>
                                  <label
                                    htmlFor="complete-visit-temp"
                                    className="block text-xs font-bold text-tertiary mb-1.5"
                                  >
                                    {t('provider.completeVisit.tempLabel')}
                                  </label>
                                  <input
                                    id="complete-visit-temp"
                                    type="text"
                                    inputMode="decimal"
                                    placeholder="36.5"
                                    disabled={busy || noteSaved}
                                    value={form.temp}
                                    onChange={(e) => setForm({ ...form, temp: e.target.value })}
                                    className="w-full min-h-[2.75rem] neu-inset rounded-xl px-3 py-2 text-sm font-semibold tabular-nums text-txt-primary dark:text-txt-darkPrimary placeholder:text-tertiary bg-transparent border border-surface-border/60 dark:border-white/10 disabled:opacity-60"
                                  />
                                </div>
                                <div>
                                  <label
                                    htmlFor="complete-visit-hr"
                                    className="block text-xs font-bold text-tertiary mb-1.5"
                                  >
                                    {t('provider.completeVisit.hrLabel')}
                                  </label>
                                  <input
                                    id="complete-visit-hr"
                                    type="number"
                                    inputMode="numeric"
                                    placeholder="75"
                                    disabled={busy || noteSaved}
                                    value={form.hr}
                                    onChange={(e) => setForm({ ...form, hr: e.target.value })}
                                    className="w-full min-h-[2.75rem] neu-inset rounded-xl px-3 py-2 text-sm font-semibold tabular-nums text-txt-primary dark:text-txt-darkPrimary placeholder:text-tertiary bg-transparent border border-surface-border/60 dark:border-white/10 disabled:opacity-60"
                                  />
                                </div>
                                <div>
                                  <label
                                    htmlFor="complete-visit-rr"
                                    className="block text-xs font-bold text-tertiary mb-1.5"
                                  >
                                    {t('provider.completeVisit.rrLabel')}
                                  </label>
                                  <input
                                    id="complete-visit-rr"
                                    type="number"
                                    inputMode="numeric"
                                    placeholder="18"
                                    disabled={busy || noteSaved}
                                    value={form.rr}
                                    onChange={(e) => setForm({ ...form, rr: e.target.value })}
                                    className="w-full min-h-[2.75rem] neu-inset rounded-xl px-3 py-2 text-sm font-semibold tabular-nums text-txt-primary dark:text-txt-darkPrimary placeholder:text-tertiary bg-transparent border border-surface-border/60 dark:border-white/10 disabled:opacity-60"
                                  />
                                </div>
                                <div>
                                  <label
                                    htmlFor="complete-visit-spo2"
                                    className="block text-xs font-bold text-tertiary mb-1.5"
                                  >
                                    {t('provider.completeVisit.spo2Label')}
                                  </label>
                                  <input
                                    id="complete-visit-spo2"
                                    type="number"
                                    inputMode="numeric"
                                    placeholder="98"
                                    disabled={busy || noteSaved}
                                    value={form.spo2}
                                    onChange={(e) => setForm({ ...form, spo2: e.target.value })}
                                    className="w-full min-h-[2.75rem] neu-inset rounded-xl px-3 py-2 text-sm font-semibold tabular-nums text-txt-primary dark:text-txt-darkPrimary placeholder:text-tertiary bg-transparent border border-surface-border/60 dark:border-white/10 disabled:opacity-60"
                                  />
                                </div>
                                <div>
                                  <label
                                    htmlFor="complete-visit-pain"
                                    className="block text-xs font-bold text-tertiary mb-1.5"
                                  >
                                    {t('provider.completeVisit.painLabel')}
                                  </label>
                                  <input
                                    ref={painRef}
                                    id="complete-visit-pain"
                                    type="number"
                                    inputMode="numeric"
                                    min="0"
                                    max="10"
                                    placeholder="0"
                                    disabled={busy || noteSaved}
                                    aria-invalid={Boolean(painError)}
                                    aria-describedby={painError ? 'complete-visit-pain-error' : undefined}
                                    value={form.pain}
                                    onChange={(e) => {
                                      setForm({ ...form, pain: e.target.value });
                                      if (painError) setPainError('');
                                    }}
                                    className={`w-full min-h-[2.75rem] neu-inset rounded-xl px-3 py-2 text-sm font-semibold tabular-nums text-txt-primary dark:text-txt-darkPrimary placeholder:text-tertiary bg-transparent border disabled:opacity-60 ${
                                      painError
                                        ? 'border-danger dark:border-danger-dark'
                                        : 'border-surface-border/60 dark:border-white/10'
                                    }`}
                                  />
                                </div>
                              </div>
                              {painError && (
                                <p
                                  id="complete-visit-pain-error"
                                  role="alert"
                                  className="text-xs font-bold text-danger dark:text-danger-dark"
                                >
                                  {painError}
                                </p>
                              )}
                            </section>

                            <hr className="border-surface-border/60 dark:border-white/10" />

                            {/* Services Rendered */}
                            <section
                              aria-labelledby="complete-visit-services-heading"
                              className="space-y-3"
                            >
                              <h3
                                id="complete-visit-services-heading"
                                className="font-display font-bold text-sm text-txt-primary dark:text-txt-darkPrimary"
                              >
                                {t('provider.completeVisit.servicesHeading')}
                              </h3>
                              <div className="flex flex-wrap gap-2">
                                {serviceOptions.map((service) => {
                                  const selected = form.services.includes(service);
                                  return (
                                    <button
                                      key={service}
                                      type="button"
                                      disabled={busy || noteSaved}
                                      aria-pressed={selected}
                                      onClick={() => toggleService(service)}
                                      className={`min-h-[2.75rem] px-3.5 py-2 rounded-xl text-xs sm:text-sm font-bold transition-all cursor-pointer disabled:opacity-60 ${
                                        selected
                                          ? 'neu-pressed border border-primary/40 text-link font-extrabold'
                                          : 'neu-btn text-txt-secondary dark:text-txt-darkSecondary'
                                      }`}
                                    >
                                      {translateService(service)}
                                    </button>
                                  );
                                })}
                              </div>
                            </section>

                            <hr className="border-surface-border/60 dark:border-white/10" />

                            {/* Clinical Assessment Notes */}
                            <section className="space-y-2">
                              <div className="flex items-baseline justify-between gap-2">
                                <label
                                  htmlFor="complete-visit-assessment"
                                  className="font-display font-bold text-sm text-txt-primary dark:text-txt-darkPrimary"
                                >
                                  {t('provider.completeVisit.assessmentLabel')}
                                </label>
                                <span className="text-xs font-semibold text-tertiary">
                                  {t('provider.completeVisit.assessmentRequiredTag')}
                                </span>
                              </div>
                              <textarea
                                ref={assessmentRef}
                                id="complete-visit-assessment"
                                rows={4}
                                required
                                disabled={busy || noteSaved}
                                aria-invalid={Boolean(assessmentError)}
                                aria-describedby={
                                  assessmentError ? 'complete-visit-assessment-error' : undefined
                                }
                                placeholder={t('provider.completeVisit.assessmentPlaceholder')}
                                value={form.text}
                                onChange={(e) => {
                                  setForm({ ...form, text: e.target.value });
                                  if (assessmentError && e.target.value.trim()) {
                                    setAssessmentError('');
                                  }
                                }}
                                className={`w-full neu-inset rounded-2xl p-3.5 text-sm leading-relaxed text-txt-primary dark:text-txt-darkPrimary placeholder:text-tertiary bg-transparent resize-y border disabled:opacity-60 ${
                                  assessmentError
                                    ? 'border-danger dark:border-danger-dark'
                                    : 'border-surface-border/60 dark:border-white/10'
                                }`}
                              />
                              {assessmentError && (
                                <p
                                  id="complete-visit-assessment-error"
                                  role="alert"
                                  className="text-xs font-bold text-danger dark:text-danger-dark"
                                >
                                  {assessmentError}
                                </p>
                              )}
                            </section>

                            <hr className="border-surface-border/60 dark:border-white/10" />

                            {/* Optional Attachment — text-only controls, no icons */}
                            <section className="space-y-2">
                              <div className="flex items-baseline justify-between gap-2">
                                <span className="font-display font-bold text-sm text-txt-primary dark:text-txt-darkPrimary">
                                  {t('provider.completeVisit.attachmentHeading')}
                                </span>
                                <span className="text-xs text-tertiary">
                                  {t('provider.completeVisit.attachmentHint')}
                                </span>
                              </div>

                              <input
                                ref={fileInputRef}
                                id="complete-visit-attachment"
                                type="file"
                                accept="image/jpeg, image/png, application/pdf"
                                disabled={busy || noteSaved}
                                onChange={handleFileChange}
                                className="hidden"
                              />

                              <div className="flex flex-wrap items-center gap-2.5">
                                <button
                                  type="button"
                                  disabled={busy || noteSaved}
                                  onClick={() => fileInputRef.current?.click()}
                                  className="neu-btn min-h-[2.75rem] px-4 py-2 rounded-2xl text-xs sm:text-sm font-bold text-txt-primary dark:text-txt-darkPrimary inline-flex items-center justify-center transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                                >
                                  {form.file
                                    ? t('provider.completeVisit.attachmentReplaceBtn')
                                    : t('provider.completeVisit.attachmentChooseBtn')}
                                </button>

                                {form.file && (
                                  <div className="flex items-center gap-2.5 min-w-0 flex-1 rounded-2xl border border-surface-border/80 dark:border-white/10 bg-surface-subtle/60 dark:bg-surface-darkAlt/60 pl-3.5 pr-1.5 py-1">
                                    <span className="text-xs sm:text-sm font-semibold text-txt-primary dark:text-txt-darkPrimary truncate flex-1">
                                      {form.file.name}
                                    </span>
                                    <button
                                      type="button"
                                      disabled={busy || noteSaved}
                                      onClick={handleRemoveFile}
                                      className="min-h-[2.75rem] min-w-[2.75rem] px-3 rounded-xl inline-flex items-center justify-center text-xs font-bold text-danger dark:text-danger-dark hover:underline cursor-pointer shrink-0 disabled:opacity-50"
                                    >
                                      {t('provider.completeVisit.attachmentRemoveBtn')}
                                    </button>
                                  </div>
                                )}
                              </div>
                            </section>
                          </>
                        )}

                        {submitError && (
                          <div
                            role="alert"
                            className="rounded-2xl border border-danger/35 dark:border-danger-dark/35 bg-danger-soft/45 dark:bg-danger-darkSoft/35 p-4 text-sm font-semibold text-danger dark:text-danger-dark leading-relaxed"
                          >
                            {submitError}
                          </div>
                        )}
                      </>
                    )}
                  </div>

                  {/* Sticky Solid Footer — matching rounded-2xl radii, single primary CTA */}
                  <footer className="bg-surface-shell border-t border-surface-border/70 dark:border-white/10 shrink-0 px-5 sm:px-6 pt-4 pb-[max(1rem,env(safe-area-inset-bottom))] flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2.5">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={safeClose}
                      className="neu-btn min-h-[2.75rem] px-5 py-2.5 rounded-2xl text-sm font-bold text-txt-secondary dark:text-txt-darkSecondary cursor-pointer disabled:opacity-50"
                    >
                      {t('provider.completeVisit.cancelBtn')}
                    </button>

                    {!loadingContext && !accessError && (
                      <button
                        type="submit"
                        disabled={busy}
                        aria-busy={busy}
                        className="neu-btn-primary min-h-[2.75rem] px-6 py-2.5 rounded-2xl text-sm font-bold text-on-primary cursor-pointer active:scale-[0.98] transition-all disabled:opacity-60"
                      >
                        {primaryLabel}
                      </button>
                    )}
                  </footer>
                </form>
              </motion.div>
            </motion.div>
          </DialogPrimitive.Content>
        </DialogPrimitive.Portal>
      </DialogPrimitive.Root>
    </MotionConfig>
  );
};

export default CompleteVisitNotesModal;
