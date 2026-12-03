import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';

vi.mock('@/contexts/AuthContext', () => ({
  useAuth: vi.fn(),
}));

import { useAuth } from '@/contexts/AuthContext';
import ProtectedRoute from './components/ProtectedRoute';

describe('ProtectedRoute profile error recovery', () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('shows a retry UI instead of an infinite spinner when profile fetch fails', () => {
    const retryProfile = vi.fn().mockResolvedValue(null);
    const logout = vi.fn();
    useAuth.mockReturnValue({
      user: { id: 'u1', email: 'test@example.com', role: null },
      authInitialized: true,
      profileError: true,
      retryProfile,
      logout,
    });

    render(
      <MemoryRouter initialEntries={['/patient/dashboard']}>
        <Routes>
          <Route element={<ProtectedRoute allowedRole="patient" />}>
            <Route path="/patient/dashboard" element={<div>Dashboard</div>} />
          </Route>
        </Routes>
      </MemoryRouter>
    );

    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(screen.getByText(/check your internet connection/i)).toBeInTheDocument();
    expect(screen.queryByText('Loading...')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /try again/i }));
    expect(retryProfile).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: /sign out/i }));
    expect(logout).toHaveBeenCalledTimes(1);
  });
});
