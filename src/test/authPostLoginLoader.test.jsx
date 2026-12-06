import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const authState = {
  user: null,
  profileError: false,
  retryProfile: vi.fn(),
  logout: vi.fn(),
  login: vi.fn(),
  register: vi.fn(),
  setPassword: vi.fn(),
};

vi.mock('@/contexts/AuthContext', () => ({
  useAuth: () => authState,
}));

vi.mock('gsap', () => ({
  default: {
    registerPlugin: vi.fn(),
    context: (fn) => {
      fn();
      return { revert: vi.fn() };
    },
    fromTo: vi.fn(),
  },
}));

vi.mock('gsap/ScrollTrigger', () => ({ ScrollTrigger: {} }));
vi.mock('@gsap/react', () => ({ useGSAP: vi.fn() }));
vi.mock('canvas-confetti', () => ({ default: vi.fn() }));

import AuthPage from '@/features/auth/pages/AuthPage';

describe('AuthPage post-login navigation and profile loading', () => {
  beforeEach(() => {
    authState.user = null;
    authState.profileError = false;
    authState.retryProfile = vi.fn().mockResolvedValue(null);
    authState.logout = vi.fn();
    authState.login = vi.fn().mockResolvedValue({ id: 'u1', role: 'patient' });
  });

  afterEach(() => {
    vi.useRealTimers();
    cleanup();
    vi.clearAllMocks();
  });

  it('shows BrandLoader for the full 3.6s animation cycle after successful login before navigating to the portal', async () => {
    vi.useFakeTimers();
    render(
      <MemoryRouter initialEntries={['/login']}>
        <Routes>
          <Route path="/login" element={<AuthPage />} />
          <Route path="/patient/dashboard" element={<div>Patient Dashboard</div>} />
        </Routes>
      </MemoryRouter>
    );

    fireEvent.change(screen.getByLabelText(/Email Address/i), {
      target: { value: 'maria@example.com' },
    });
    fireEvent.change(screen.getByLabelText(/^Password$/i), {
      target: { value: 'secret123' },
    });

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Sign In/i }));
      await Promise.resolve();
    });

    expect(authState.login).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('progressbar', { name: /Opening your MuntiCares portal/i })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: /Opening your portal/i })).toBeInTheDocument();
    expect(screen.queryByText('Patient Dashboard')).not.toBeInTheDocument();

    await act(async () => {
      vi.advanceTimersByTime(3599);
    });
    expect(screen.queryByText('Patient Dashboard')).not.toBeInTheDocument();

    await act(async () => {
      vi.advanceTimersByTime(1);
    });
    expect(screen.getByText('Patient Dashboard')).toBeInTheDocument();
  });

  it('shows the portal loader while an authenticated session is still resolving its profile', () => {
    authState.user = { id: 'u1', email: 'maria@example.com', role: null };

    render(
      <MemoryRouter initialEntries={['/login']}>
        <Routes>
          <Route path="/login" element={<AuthPage />} />
        </Routes>
      </MemoryRouter>
    );

    expect(screen.getByRole('progressbar', { name: /Opening your MuntiCares portal/i })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: /Opening your portal/i })).toBeInTheDocument();
  });

  it('shows a retry UI on the auth page when profile fetch fails instead of stranding the user', async () => {
    authState.user = { id: 'u1', email: 'maria@example.com', role: null };
    authState.profileError = true;

    render(
      <MemoryRouter initialEntries={['/login']}>
        <Routes>
          <Route path="/login" element={<AuthPage />} />
        </Routes>
      </MemoryRouter>
    );

    expect(screen.getByRole('alert')).toBeInTheDocument();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /try again/i }));
    });
    expect(authState.retryProfile).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: /sign out/i }));
    expect(authState.logout).toHaveBeenCalledTimes(1);
  });
});
