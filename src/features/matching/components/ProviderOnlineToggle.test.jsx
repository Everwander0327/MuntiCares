import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import ProviderOnlineToggle from './ProviderOnlineToggle';

const toastMock = vi.hoisted(() => {
  const fn = vi.fn();
  fn.error = vi.fn();
  fn.success = vi.fn();
  return fn;
});

const serviceMock = vi.hoisted(() => ({
  getProviderOnlineStatus: vi.fn(),
  setProviderOnline: vi.fn(),
  heartbeatProviderPresence: vi.fn(),
}));

vi.mock('react-hot-toast', () => ({ default: toastMock }));
vi.mock('../services/matchingService', () => serviceMock);
vi.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'prov-1', role: 'provider' } }),
}));
vi.mock('@/contexts/LanguageContext', () => ({
  useLanguage: () => ({ t: (key) => key }),
}));

describe('ProviderOnlineToggle', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    cleanup();
  });

  it('toggles verified provider online via set_provider_online RPC', async () => {
    serviceMock.getProviderOnlineStatus.mockResolvedValue({
      is_online: false,
      is_approved: true,
      professional_id_status: 'verified',
      auto_offlined_at: null,
      auto_offline_reason: null,
    });
    serviceMock.setProviderOnline.mockResolvedValue({
      ok: true,
      is_online: true,
      has_push_subscription: true,
    });

    render(<ProviderOnlineToggle />);
    const toggle = await screen.findByTestId('provider-online-toggle');
    await waitFor(() => expect(toggle).not.toBeDisabled());
    expect(toggle).not.toHaveAttribute('aria-disabled');
    expect(toggle).toHaveAttribute('aria-checked', 'false');
    const ruleNote = screen.getByTestId('provider-online-rule-note');
    expect(toggle).toHaveAttribute('aria-describedby', ruleNote.id);
    expect(ruleNote).toHaveTextContent('provider.matching.autoOfflineRuleNote');

    fireEvent.click(toggle);
    await waitFor(() => {
      expect(serviceMock.setProviderOnline).toHaveBeenCalledWith(true, { tabOpen: true });
      expect(toggle).toHaveAttribute('aria-checked', 'true');
    });
  });

  it('blocks unverified provider from going online and surfaces auto-offline notifications', async () => {
    serviceMock.getProviderOnlineStatus.mockResolvedValue({
      is_online: false,
      is_approved: false,
      professional_id_status: 'pending',
      auto_offlined_at: '2030-01-15T10:00:00Z',
      auto_offline_reason: 'missed_offers',
    });

    render(<ProviderOnlineToggle />);
    const toggle = await screen.findByTestId('provider-online-toggle');
    await waitFor(() => expect(toggle).not.toBeDisabled());
    expect(toggle).toHaveAttribute('aria-disabled', 'true');
    expect(toggle.className).toContain('border-dashed');

    expect(toastMock).toHaveBeenCalledWith(
      'provider.matching.autoOfflineMissedToast',
      expect.objectContaining({ duration: 6000 })
    );

    fireEvent.click(toggle);
    expect(toastMock.error).toHaveBeenCalledWith('provider.matching.verifyToGoOnlineToast');
    expect(serviceMock.setProviderOnline).not.toHaveBeenCalled();
  });
});
