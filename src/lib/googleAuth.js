import { getFriendlyErrorMessage, parseAuthUrlError } from './errorMessages';

export async function startGoogleSignIn(auth, { accepted, origin }) {
  if (!accepted) {
    throw new Error(getFriendlyErrorMessage('Please accept the privacy notice', { context: 'google' }));
  }
  const { error } = await auth.signInWithOAuth({
    provider: 'google',
    options: {
      redirectTo: `${origin.replace(/\/$/, '')}/login`,
      scopes: 'openid email profile',
      queryParams: { prompt: 'select_account' },
    },
  });
  if (error) {
    throw Object.assign(
      new Error(getFriendlyErrorMessage(error, { context: 'google' })),
      { code: error.code }
    );
  }
}
export function googleCallbackError(search, hash) {
  return parseAuthUrlError(search, hash, { context: 'google' });
}
