import { lazy, Suspense, useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/contexts/AuthContext';
import { useLanguage } from '@/contexts/LanguageContext';
import { ensurePatientCoords } from '@/features/tracking/services/geocoding';
import { usePatientMatch } from '../contexts/PatientMatchContext';
import FloatingRadarLauncher from './FloatingRadarLauncher';
import PatientMatchWaitingView from './PatientMatchWaitingView';

const AutoMatchModal = lazy(() => import('./AutoMatchModal'));
const VisitDestinationModal = lazy(() =>
  import('@/features/tracking/components/VisitDestinationModal')
);
const IDLE_LAUNCHER_PATHS = new Set(['/patient/dashboard', '/patient/providers']);

/**
 * App-shell host for the compact floating radar launcher,
 * 2-step Care Request sheet, and unified Live Dispatch / Confirmed / Recovery view.
 */
export default function PatientMatchPanel() {
  const ctx = usePatientMatch();
  const { user } = useAuth();
  const { t } = useLanguage();
  const { pathname } = useLocation();

  const [patientHome, setPatientHome] = useState(null);
  const [visitDestination, setVisitDestination] = useState(null);
  const [destinationModalOpen, setDestinationModalOpen] = useState(false);

  const shouldLoadPatientLocation = Boolean(user?.id && (ctx?.isFormOpen || destinationModalOpen));

  useEffect(() => {
    if (!user?.id) {
      setPatientHome(null);
      setVisitDestination(null);
      return undefined;
    }
    if (!shouldLoadPatientLocation || patientHome !== null) return undefined;

    let active = true;
    (async () => {
      try {
        const { data } = await supabase
          .from('patients')
          .select('address, latitude, longitude')
          .eq('user_id', user.id)
          .maybeSingle();
        if (!active) return;

        const address = data?.address || '';
        setPatientHome({
          address,
          lat: data?.latitude ?? null,
          lng: data?.longitude ?? null,
        });

        if (data?.latitude != null && data?.longitude != null) {
          setVisitDestination((prev) =>
            prev || {
              lat: data.latitude,
              lng: data.longitude,
              address,
              source: 'patient_home',
              confirmed: true,
              version: 0,
            }
          );
        } else if (address) {
          const coords = await ensurePatientCoords(user.id);
          if (!active || !coords) return;
          setVisitDestination((prev) =>
            prev || {
              ...coords,
              address,
              source: 'geocoded',
              confirmed: false,
              version: 0,
            }
          );
        }
      } catch {
        // Non-blocking fallback: user can pin location inside VisitDestinationModal
      }
    })();

    return () => {
      active = false;
    };
  }, [user?.id, shouldLoadPatientLocation, patientHome]);

  if (!ctx) return null;

  if (!ctx.isWaitingOpen && !ctx.isFormOpen) {
    const hasActiveMatch =
      ctx.activeMatch?.status === 'searching' || ctx.activeMatch?.status === 'matched';
    if (!hasActiveMatch && !IDLE_LAUNCHER_PATHS.has(pathname.replace(/\/+$/, ''))) {
      return null;
    }
    return (
      <FloatingRadarLauncher
        activeMatch={ctx.activeMatch}
        elapsedNowMs={ctx.elapsedNowMs}
        onOpenForm={ctx.openMatchForm}
        onOpenWaiting={ctx.openWaitingPanel}
      />
    );
  }

  return (
    <>
      {ctx.isFormOpen && (
        <Suspense fallback={null}>
          <AutoMatchModal
            isOpen={ctx.isFormOpen}
            onClose={ctx.closeMatchForm}
            patientHome={patientHome}
            visitDestination={visitDestination}
            initialDraft={ctx.lastRequestDraft}
            onOpenDestinationModal={() => setDestinationModalOpen(true)}
          />
        </Suspense>
      )}

      {destinationModalOpen && (
        <Suspense fallback={null}>
          <VisitDestinationModal
            isOpen={destinationModalOpen}
            onClose={() => setDestinationModalOpen(false)}
            initial={visitDestination?.confirmed === false ? null : visitDestination}
            initialCenter={visitDestination?.confirmed === false ? visitDestination : null}
            homeAddress={patientHome?.address || ''}
            title={t('patient.providers.visitModalTitle')}
            description={t('patient.providers.visitModalDesc')}
            confirmLabel={t('patient.providers.visitModalConfirmBtn')}
            onConfirm={(dest) => {
              setVisitDestination({ ...dest, source: 'booking', version: 1, confirmed: true });
            }}
          />
        </Suspense>
      )}

      <PatientMatchWaitingView
        isOpen={ctx.isWaitingOpen}
        match={ctx.activeMatch}
        matchedProviderName={ctx.matchedProvider.name}
        matchedProviderAvatarUrl={ctx.matchedProvider.avatarUrl}
        matchedProviderVerified={ctx.matchedProvider.isVerified}
        matchedProviderLoaded={ctx.matchedProvider.loaded}
        radiusSteps={null}
        elapsedNowMs={ctx.elapsedNowMs}
        cancelling={ctx.cancelling}
        confirmingCancel={ctx.confirmingCancel}
        onSetConfirmingCancel={ctx.setConfirmingCancel}
        onKeepInBackground={ctx.closeWaitingToBackground}
        onConfirmCancel={ctx.handleCancelSearch}
        onViewMyRequests={ctx.handleViewMyRequests}
        onBrowseProviders={ctx.handleBrowseProviders}
        onTryAnotherTime={ctx.handleTryAnotherTime}
        onMessageProvider={ctx.handleMessageProvider}
      />
    </>
  );
}
