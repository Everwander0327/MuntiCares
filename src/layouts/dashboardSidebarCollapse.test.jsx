import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

import DashboardLayout from './DashboardLayout';
import { ThemeProvider } from '../contexts/ThemeContext';

const memoryStore = new Map();
const localStorageStub = {
  getItem: (key) => (memoryStore.has(key) ? memoryStore.get(key) : null),
  setItem: (key, value) => memoryStore.set(key, String(value)),
  removeItem: (key) => memoryStore.delete(key),
  clear: () => memoryStore.clear(),
};
for (const target of [globalThis, window]) {
  Object.defineProperty(target, 'localStorage', { configurable: true, value: localStorageStub });
}

Object.defineProperty(window, 'matchMedia', {
  configurable: true,
  writable: true,
  value: vi.fn((query) => ({
    matches: query.includes('min-width: 1024px'),
    media: query,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    addListener: vi.fn(),
    removeListener: vi.fn(),
  })),
});

const authValue = {
  user: { id: 'admin-1', full_name: 'System Admin', role: 'admin', avatar_url: '' },
  authInitialized: true,
  updateUser: vi.fn(),
  logout: vi.fn().mockResolvedValue(undefined),
};

vi.mock('../contexts/AuthContext', () => ({
  useAuth: () => authValue,
}));

vi.mock('../lib/supabase', () => {
  const chainHandler = {
    get(_, prop) {
      if (prop === 'then') {
        return (onFulfilled, onRejected) =>
          Promise.resolve({ data: null, error: null, count: 0 }).then(onFulfilled, onRejected);
      }
      return vi.fn().mockImplementation(() => new Proxy({}, chainHandler));
    },
  };
  const chain = new Proxy({}, chainHandler);
  const channel = { on: vi.fn(() => channel), subscribe: vi.fn(() => channel) };
  return {
    supabase: {
      from: vi.fn(() => chain),
      channel: vi.fn(() => channel),
      removeChannel: vi.fn(),
      removeAllChannels: vi.fn(),
      auth: {
        getSession: vi.fn().mockResolvedValue({ data: { session: null }, error: null }),
        onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe: vi.fn() } } })),
        signOut: vi.fn().mockResolvedValue({ error: null }),
      },
    },
  };
});

async function renderLayout() {
  const result = render(
    <ThemeProvider>
      <MemoryRouter initialEntries={['/admin/dashboard']}>
        <DashboardLayout role="admin">
          <div>page body</div>
        </DashboardLayout>
      </MemoryRouter>
    </ThemeProvider>,
  );
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  return result;
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  memoryStore.clear();
  document.body.className = '';
});

describe('DashboardLayout sidebar collapse animation', () => {
  it('toggles desktop width directly without snapping child alignment classes', async () => {
    await renderLayout();

    const aside = document.querySelector('aside');
    const toggle = screen.getByRole('button', { name: /collapse sidebar/i });
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(aside.className).toContain('lg:w-[15rem]');
    expect(aside.className).toContain('ease-fluid');

    fireEvent.click(toggle);

    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(aside.className).toContain('lg:w-[4.25rem]');
    expect(aside.className).toContain('w-[15rem]');
    // Icons stay pinned on the rail axis instead of snapping to center mid-transition.
    expect(aside.innerHTML).not.toContain('lg:justify-center');
    expect(aside.innerHTML).not.toContain('lg:mx-auto');
  });

  it('clears a collapsed nav tooltip when the sidebar expands', async () => {
    await renderLayout();

    const toggle = screen.getByRole('button', { name: /collapse sidebar/i });
    fireEvent.click(toggle);

    const overviewLink = screen.getByRole('link', { name: 'Overview' });
    fireEvent.focus(overviewLink);
    expect(screen.getByRole('tooltip')).toHaveTextContent('Overview');

    fireEvent.click(toggle);
    expect(screen.queryByRole('tooltip')).toBeNull();
  });
});
