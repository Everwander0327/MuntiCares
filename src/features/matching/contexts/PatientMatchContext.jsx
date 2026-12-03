import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { useLanguage } from '@/contexts/LanguageContext';
import { getActiveMatchRequest } from '../services/matchingService';
import { useMatchRequestWatcher } from '../hooks/useMatchRequestWatcher';

const PatientMatchContext = createContext(null);

export function PatientMatchProvider({ children }) {
  const { user } = useAuth();
  const { t } = useLanguage();
  const navigate = useNavigate();

  const [activeMatch, setActiveMatch] = useState(null);
  const [isWaitingOpen, setIsWaitingOpen] = useState(false);
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [confirmingCancel, setConfirmingCancel] = useState(false);
  const [formOpenNonce, setFormOpenNonce] = useState(0);
  const [lastRequestDraft, setLastRequestDraft] = useState(null);

  const patientId = user?.role === 'patient' ? user?.id : null;

  const handleStatusTransition = useCallback((row) => {
    if (row?.status === 'matched' || row?.status === 'expired') {
      setIsWaitingOpen(true);
    }
  }, []);

  const {
    matchedProvider,
    resetMatchedProvider,
    cancelling,
    elapsedNowMs,
    setElapsedNowMs,
    handleCancelSearch,
  } = useMatchRequestWatcher({
    enabled: Boolean(patientId),
    activeMatch,
    setActiveMatch,
    t,
    onStatusTransition: handleStatusTransition,
  });

  // Resume any in-progress server search on app-shell mount or patient sign-in
  useEffect(() => {
    if (!patientId) {
      setActiveMatch(null);
      setIsWaitingOpen(false);
      setIsFormOpen(false);
      resetMatchedProvider();
      setConfirmingCancel(false);
      setLastRequestDraft(null);
      return undefined;
    }

    let mounted = true;
    getActiveMatchRequest(patientId)
      .then((row) => {
        if (!mounted) return;
        if (row && row.status === 'searching') {
          setActiveMatch(row);
        } else {
          setActiveMatch((prev) => (prev?.status === 'searching' ? null : prev));
        }
      })
      .catch(() => {});

    return () => {
      mounted = false;
    };
  }, [patientId, resetMatchedProvider]);

  // Reset inline cancel confirmation whenever match state or visibility changes
  useEffect(() => {
    setConfirmingCancel(false);
  }, [activeMatch?.id, activeMatch?.status, isWaitingOpen]);

  const openMatchForm = useCallback(() => {
    setIsWaitingOpen(false);
    setConfirmingCancel(false);
    setLastRequestDraft(null);
    setIsFormOpen(true);
    setFormOpenNonce((n) => n + 1);
  }, []);

  const closeMatchForm = useCallback(() => {
    setIsFormOpen(false);
  }, []);

  const startWatchingMatch = useCallback(
    (matchRow, { open = true, draft = null } = {}) => {
      if (!matchRow) return;
      resetMatchedProvider();
      setConfirmingCancel(false);
      setElapsedNowMs(Date.now());
      setLastRequestDraft(
        draft || {
          service: matchRow.service || '',
          notes: '',
          preferredMode: 'now',
        }
      );
      setIsFormOpen(false);
      setActiveMatch(matchRow);
      setIsWaitingOpen(Boolean(open));
    },
    [resetMatchedProvider, setElapsedNowMs]
  );

  const openWaitingPanel = useCallback(() => {
    if (activeMatch) {
      setIsWaitingOpen(true);
    }
  }, [activeMatch]);

  const closeWaitingToBackground = useCallback(() => {
    if (cancelling) return;
    setIsWaitingOpen(false);
    setConfirmingCancel(false);
    // Keep activeMatch while searching OR matched so FloatingRadarLauncher's
    // "Matched · View" pill remains reachable until explicit navigation or new search.
    if (activeMatch && activeMatch.status !== 'searching' && activeMatch.status !== 'matched') {
      setActiveMatch(null);
      resetMatchedProvider();
    }
  }, [cancelling, activeMatch, resetMatchedProvider]);

  const handleViewMyRequests = useCallback(() => {
    const highlightId = activeMatch?.matched_request_id;
    setIsWaitingOpen(false);
    setActiveMatch(null);
    resetMatchedProvider();
    navigate(
      highlightId
        ? `/patient/requests?highlight=${encodeURIComponent(highlightId)}`
        : '/patient/requests'
    );
  }, [activeMatch?.matched_request_id, navigate, resetMatchedProvider]);

  const handleMessageProvider = useCallback(() => {
    const providerId = activeMatch?.matched_provider_id;
    setIsWaitingOpen(false);
    setActiveMatch(null);
    resetMatchedProvider();
    navigate(
      providerId
        ? `/patient/messages?provider=${encodeURIComponent(providerId)}`
        : '/patient/messages'
    );
  }, [activeMatch?.matched_provider_id, navigate, resetMatchedProvider]);

  const handleBrowseProviders = useCallback(() => {
    setIsWaitingOpen(false);
    setActiveMatch(null);
    resetMatchedProvider();
    navigate('/patient/providers');
  }, [navigate, resetMatchedProvider]);

  const handleTryAnotherTime = useCallback(() => {
    setLastRequestDraft((prev) => ({
      service: prev?.service || activeMatch?.service || '',
      notes: prev?.notes || '',
      preferredMode: 'later',
    }));
    setIsWaitingOpen(false);
    setActiveMatch(null);
    resetMatchedProvider();
    setIsFormOpen(true);
    setFormOpenNonce((n) => n + 1);
  }, [activeMatch?.service, resetMatchedProvider]);

  const value = useMemo(
    () => ({
      activeMatch,
      hasActiveSearch: activeMatch?.status === 'searching',
      isWaitingOpen: Boolean(activeMatch && isWaitingOpen),
      isFormOpen,
      setFormOpen: setIsFormOpen,
      openMatchForm,
      closeMatchForm,
      matchedProvider,
      lastRequestDraft,
      cancelling,
      confirmingCancel,
      setConfirmingCancel,
      elapsedNowMs,
      formOpenNonce,
      startWatchingMatch,
      openWaitingPanel,
      closeWaitingToBackground,
      handleCancelSearch,
      handleViewMyRequests,
      handleMessageProvider,
      handleBrowseProviders,
      handleTryAnotherTime,
    }),
    [
      activeMatch,
      isWaitingOpen,
      isFormOpen,
      openMatchForm,
      closeMatchForm,
      matchedProvider,
      lastRequestDraft,
      cancelling,
      confirmingCancel,
      elapsedNowMs,
      formOpenNonce,
      startWatchingMatch,
      openWaitingPanel,
      closeWaitingToBackground,
      handleCancelSearch,
      handleViewMyRequests,
      handleMessageProvider,
      handleBrowseProviders,
      handleTryAnotherTime,
    ]
  );

  return (
    <PatientMatchContext.Provider value={value}>
      {children}
    </PatientMatchContext.Provider>
  );
}

export function usePatientMatch() {
  return useContext(PatientMatchContext);
}
