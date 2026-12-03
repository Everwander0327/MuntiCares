import { supabase } from '@/lib/supabase';
import { getFriendlyErrorMessage } from '@/lib/errorMessages';

function buildDocumentError(error, fallbackKey = 'errors.records.documentUnavailable') {
  const friendly = new Error(
    getFriendlyErrorMessage(error, { context: 'records', fallbackKey })
  );
  if (error && typeof error === 'object') {
    if (error.code) friendly.code = error.code;
    friendly.cause = error;
  }
  return friendly;
}

/** Return the link only after its authorized issuance has been recorded. */
export async function getAuditedDocumentUrl(patientId, filePath) {
  if (!patientId || !filePath) {
    throw buildDocumentError(
      { message: 'Missing document details' },
      'errors.records.documentLinkInvalid'
    );
  }
  const { data, error } = await supabase.functions.invoke('medical-document-link', {
    body: { patientId, filePath },
  });
  if (error) throw buildDocumentError(error);
  if (data?.error) throw buildDocumentError(data.error);
  if (!data?.signedUrl) {
    throw buildDocumentError({ message: 'Document link unavailable' });
  }
  return data.signedUrl;
}
