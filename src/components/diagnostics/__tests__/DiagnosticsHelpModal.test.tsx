import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Sidebar } from '../../Sidebar';
import { Diagnostics } from '../../../pages/Diagnostics';
import {
  DIAGNOSTICS_INTRO_SEEN_KEY,
  DiagnosticsHelpModal,
  markDiagnosticsIntroSeen,
} from '../DiagnosticsHelpModal';

const mockListCandidates = vi.fn().mockResolvedValue([]);

vi.mock('../../../lib/tauri', () => ({
  api: {
    listDiagnosticCandidates: (...args: unknown[]) => mockListCandidates(...args),
  },
}));

vi.mock('../../../lib/auth', () => ({
  useAuth: () => ({
    status: {
      configured: true,
      authenticated: false,
      username: null,
      os_auth_available: false,
      auth_method: 'password_fallback',
      provider_name: 'Password',
    },
    logout: vi.fn(),
    openLoginModal: vi.fn(),
    requireAuth: vi.fn(),
  }),
}));

describe('DiagnosticsHelpModal & ? icon triggers', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
  });

  it('opens help modal from Sidebar circular ? icon without switching tabs', async () => {
    const user = userEvent.setup();
    const onTabChange = vi.fn();
    const onOpenHelp = vi.fn();

    render(
      <Sidebar
        currentTab="dashboard"
        onTabChange={onTabChange}
        safetyStage="T1ReadOnly"
        criticalCount={0}
        warningCount={0}
        onOpenDiagnosticsHelp={onOpenHelp}
      />
    );

    await user.click(screen.getByRole('button', { name: /About Diagnostics/i }));
    expect(onOpenHelp).toHaveBeenCalledTimes(1);
    expect(onTabChange).not.toHaveBeenCalled();

    // Clicking the Diagnostics label itself still navigates normally.
    await user.click(screen.getByRole('button', { name: /^Diagnostics$/i }));
    expect(onTabChange).toHaveBeenCalledWith('diagnostics');
  });

  it('shows Open Diagnostics on other pages, marks intro seen, and navigates', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    const onOpenDiagnostics = vi.fn();

    render(
      <DiagnosticsHelpModal
        isOpen={true}
        isOnDiagnosticsPage={false}
        onClose={onClose}
        onOpenDiagnostics={onOpenDiagnostics}
      />
    );

    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getByText(/What is Diagnostics For\?/i)).toBeInTheDocument();
    expect(screen.getByText(/Diagnostics discovery sends no commands/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Open Diagnostics/i }));
    expect(localStorage.getItem(DIAGNOSTICS_INTRO_SEEN_KEY)).toBe('true');
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onOpenDiagnostics).toHaveBeenCalledTimes(1);
  });

  it('shows Got it when already on Diagnostics and dismisses on Escape', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();

    render(
      <DiagnosticsHelpModal
        isOpen={true}
        isOnDiagnosticsPage={true}
        onClose={onClose}
      />
    );

    expect(screen.getByRole('button', { name: /Got it/i })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Open Diagnostics/i })).not.toBeInTheDocument();

    await user.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('moves focus into the modal, traps Tab cycling, and restores focus on close', async () => {
    const user = userEvent.setup();

    const { rerender } = render(
      <>
        <button type="button">Outside Trigger</button>
        <DiagnosticsHelpModal
          isOpen={false}
          isOnDiagnosticsPage={false}
          onClose={() => {}}
          onOpenDiagnostics={() => {}}
        />
      </>
    );

    const trigger = screen.getByRole('button', { name: 'Outside Trigger' });
    trigger.focus();
    expect(trigger).toHaveFocus();

    rerender(
      <>
        <button type="button">Outside Trigger</button>
        <DiagnosticsHelpModal
          isOpen={true}
          isOnDiagnosticsPage={false}
          onClose={() => {}}
          onOpenDiagnostics={() => {}}
        />
      </>
    );

    const closeIcon = screen.getByRole('button', { name: /Close dialog/i });
    const openBtn = screen.getByRole('button', { name: /Open Diagnostics/i });
    expect(closeIcon).toHaveFocus();

    await user.tab({ shift: true });
    expect(openBtn).toHaveFocus();

    await user.tab();
    expect(closeIcon).toHaveFocus();

    rerender(
      <>
        <button type="button">Outside Trigger</button>
        <DiagnosticsHelpModal
          isOpen={false}
          isOnDiagnosticsPage={false}
          onClose={() => {}}
          onOpenDiagnostics={() => {}}
        />
      </>
    );
    expect(trigger).toHaveFocus();
  });

  it('auto-opens help once on first visit to Diagnostics, persists seen state, and allows reopening', async () => {
    const user = userEvent.setup();
    const onOpenHelp = vi.fn();

    const { unmount } = render(<Diagnostics onOpenHelp={onOpenHelp} />);
    await waitFor(() => {
      expect(onOpenHelp).toHaveBeenCalledTimes(1);
    });
    unmount();

    // After marking intro seen, remounting must not auto-open again.
    markDiagnosticsIntroSeen();
    onOpenHelp.mockClear();

    render(<Diagnostics onOpenHelp={onOpenHelp} />);
    await waitFor(() => {
      expect(mockListCandidates).toHaveBeenCalled();
    });
    expect(onOpenHelp).not.toHaveBeenCalled();

    // Header ? button still re-opens the help modal on demand.
    await user.click(screen.getByRole('button', { name: /About Diagnostics/i }));
    expect(onOpenHelp).toHaveBeenCalledTimes(1);
  });
});
