import { getFriendlyErrorMessage } from './errorMessages';

export const needsAccountSetup = (user) => user?.setup_pending === true;
export async function verifySignupCode(auth, email, code) {
  if (!/^\d{6}$/.test(code)) throw new Error(getFriendlyErrorMessage('Enter the 6-digit code from your email.', { context: 'setup' }));
  const { error } = await auth.verifyOtp({ email, token: code, type: 'email' });
  if (error) {
    throw Object.assign(
      new Error(getFriendlyErrorMessage(error, { context: 'setup', fallbackKey: 'auth.errors.setupCodeInvalid' })),
      { code: error.code }
    );
  }
}
export function setupSessionError() {
  return Object.assign(new Error(getFriendlyErrorMessage({ code: 'setup_session_expired' }, { context: 'setup' })), { code: 'setup_session_expired' });
}
export async function setupAction(client, action, values = {}) {
  const { data: current, error: sessionError } = await client.auth.getSession();
  if (sessionError || !current?.session) throw setupSessionError();
  const { data, error } = await client.functions.invoke('account-setup', { body: { action, ...values }, headers: { Authorization: `Bearer ${current.session.access_token}` } });
  if (error) {
    if (error.context?.status === 401) throw setupSessionError();
    let payloadError = '';
    try { payloadError = (await error.context.json()).error || ''; } catch { /* no JSON response */ }
    const message = getFriendlyErrorMessage(
      { message: payloadError || error.message, status: error.context?.status, code: error.code },
      { context: 'setup', fallbackKey: 'auth.errors.setupFailed' }
    );
    throw new Error(message);
  }
  if (!data?.ok) {
    throw new Error(
      getFriendlyErrorMessage(
        { message: data?.error, code: data?.code },
        { context: 'setup', fallbackKey: 'auth.errors.setupFailed' }
      )
    );
  }
  if (data.session) {
    const { error: replacementError } = await client.auth.setSession(data.session);
    if (replacementError) throw setupSessionError();
  }
}
