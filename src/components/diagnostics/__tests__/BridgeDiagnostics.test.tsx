import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { BridgeProbePanel } from '../BridgeProbePanel';
import { AnalysisResultsStep } from '../AnalysisResultsStep';
import { CommandTestBench } from '../CommandTestBench';
import { ReportPreviewStep } from '../ReportPreviewStep';
import type { DeviceCandidate, DiagnosticAnalysis } from '../../../lib/types';

const mockProbeBridge = vi.fn();
const mockGetFallbackHost = vi.fn().mockResolvedValue('upsed-bridge.local');
const mockRenderReport = vi.fn();

vi.mock('../../../lib/auth', () => ({
  useAuth: () => ({
    status: { authenticated: true, os_auth_available: false, provider_name: 'Mock', user: 'admin' },
    requireAuth: async (action: () => Promise<void>) => action(),
    requireFreshAuth: async (action: () => Promise<void>) => action(),
    openLoginModal: vi.fn(),
    logout: vi.fn(),
  }),
}));

vi.mock('../../../lib/tauri', () => ({
  api: {
    probeDiagnosticBridge: (...args: unknown[]) => mockProbeBridge(...args),
    getBridgeFallbackHost: (...args: unknown[]) => mockGetFallbackHost(...args),
    renderDiagnosticsReport: (...args: unknown[]) => mockRenderReport(...args),
  },
}));

const probedBridge: DeviceCandidate = {
  candidate_id: 'bridge:BRIDGE:WS:192.168.1.50:81',
  transport: 'Esp32Bridge',
  port_name: 'BRIDGE:WS:192.168.1.50:81',
  display_label: 'ESP32 UPSED Bridge (Wi-Fi WebSocket Bridge)',
  manufacturer: 'UPSED',
  product: 'Wi-Fi WebSocket Bridge',
  confidence: 'Confirmed',
  is_likely_ups: true,
  match_reasons: ['Verified UPSED Bridge v1.9.0 via JSON-RPC ping (9600 baud)'],
  is_actively_connected: false,
  confirmed_protocol_id: '01',
  has_usb_serial: false,
  bridge_fw: '1.9.0',
  bridge_mac: 'AA:BB:CC:DD:EE:FF',
};

const bridgeAnalysis: DiagnosticAnalysis = {
  candidate: probedBridge,
  identification_status: 'Confirmed',
  status_explanation: 'Confirmed Voltronic UPS (protocol P01).',
  baud_rates_tried: [2400, 9600],
  baud_rate_used: 9600,
  confirmed_protocol_id: '01',
  firmware_version: '00072.10',
  model_name: 'WPHVT1K0',
  serial_number_detected: false,
  readback_values: {},
  queries: [],
  bridge_context: {
    firmware_version: '1.9.0',
    active_transport: 'websocket',
    ups_baud: 9600,
    saved_ups_baud: 2400,
    mode: 'diagnostics',
    psram_active: true,
    cache_hits: 4,
    cache_misses: 1,
    raw_mac: 'AA:BB:CC:DD:EE:FF',
    raw_ssid: 'MyWiFi',
    raw_ip: '192.168.1.50',
    recent_ups_logs: ['[INFO] [ESP32-FW] [DIAG] Entered Diagnostics Mode'],
  },
  app_version: '0.5.0',
  os_name: 'linux',
  os_arch: 'x86_64',
  generated_at_utc: '2026-12-26T10:00:00Z',
};

describe('ESP32 Bridge Diagnostics UI', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRenderReport.mockImplementation(async (_a, _m, opts) => ({
      title: '[Diagnostics] WPHVT1K0 (Confirmed, P01)',
      markdown: opts.include_bridge_logs ? 'BRIDGE_LOGS=INCLUDED' : 'BRIDGE_LOGS=REDACTED',
      json: '{}',
      included_sections: ['Identification Summary', 'ESP32 Bridge Metadata'],
      redacted_fields: opts.include_bridge_logs ? [] : ['Recent Bridge UART Logs'],
    }));
  });

  it('probes an unconnected Wi-Fi ESP32 bridge via bridge.ping and selects it', async () => {
    const user = userEvent.setup();
    const onBridgeFound = vi.fn();
    const onClose = vi.fn();
    mockProbeBridge.mockResolvedValueOnce(probedBridge);

    render(
      <BridgeProbePanel
        isOpen={true}
        candidates={[]}
        onClose={onClose}
        onBridgeFound={onBridgeFound}
      />
    );

    const input = screen.getByLabelText(/Bridge hostname or IP address/i);
    await user.clear(input);
    await user.type(input, '192.168.1.50');
    await user.click(screen.getByRole('button', { name: /Probe Bridge/i }));

    await waitFor(() => {
      expect(mockProbeBridge).toHaveBeenCalledWith('192.168.1.50');
      expect(onBridgeFound).toHaveBeenCalledWith(probedBridge);
      expect(onClose).toHaveBeenCalled();
    });
  });

  it('shows Bridge Diagnostics Mode banner, enables baud retry, and offers Save Baud Rate to Bridge Flash', async () => {
    const user = userEvent.setup();
    const onExit = vi.fn();
    const onSaveBaud = vi.fn();
    const onRerun = vi.fn();

    render(
      <AnalysisResultsStep
        analysis={bridgeAnalysis}
        isReanalyzing={false}
        bridgeLeaseActive={true}
        onExitBridgeDiagnostics={onExit}
        onSaveBridgeBaud={onSaveBaud}
        onRerunWithBaud={onRerun}
        onOpenTestBench={() => {}}
        onContinueToReport={() => {}}
        onBack={() => {}}
        showTestBench={false}
      />
    );

    expect(screen.getByTestId('bridge-diagnostics-banner')).toHaveTextContent(/v1\.9\.0/i);
    expect(screen.getByRole('button', { name: /Re-run at Baud/i })).toBeEnabled();

    await user.click(screen.getByRole('button', { name: /Save 9600 Baud to Bridge Flash/i }));
    expect(onSaveBaud).toHaveBeenCalledWith(9600);

    await user.click(screen.getByRole('button', { name: /Exit Diagnostics Mode/i }));
    expect(onExit).toHaveBeenCalled();
  });

  it('shows opt-in bridge UART logs redaction toggle (off by default) for bridge reports', async () => {
    const user = userEvent.setup();

    render(
      <ReportPreviewStep
        analysis={bridgeAnalysis}
        manualTests={[]}
        onBack={() => {}}
        onCancel={() => {}}
      />
    );

    await waitFor(() => {
      expect(screen.getByTestId('report-preview-content')).toHaveTextContent(
        'BRIDGE_LOGS=REDACTED'
      );
    });

    const toggle = screen.getByLabelText(/Include recent scrubbed bridge UART logs/i);
    expect(toggle).not.toBeChecked();

    await user.click(toggle);
    await waitFor(() => {
      expect(screen.getByTestId('report-preview-content')).toHaveTextContent(
        'BRIDGE_LOGS=INCLUDED'
      );
    });
  });

  it('ignores a late probe completion after the panel is closed/cancelled', async () => {
    const user = userEvent.setup();
    const onBridgeFound = vi.fn();
    const onClose = vi.fn();

    let resolveProbe!: (val: DeviceCandidate) => void;
    mockProbeBridge.mockReturnValueOnce(
      new Promise<DeviceCandidate>((resolve) => {
        resolveProbe = resolve;
      })
    );

    const { rerender } = render(
      <BridgeProbePanel
        isOpen={true}
        candidates={[]}
        onClose={onClose}
        onBridgeFound={onBridgeFound}
      />
    );

    await user.click(screen.getByRole('button', { name: /Probe Bridge/i }));
    rerender(
      <BridgeProbePanel
        isOpen={false}
        candidates={[]}
        onClose={onClose}
        onBridgeFound={onBridgeFound}
      />
    );

    resolveProbe(probedBridge);
    await Promise.resolve();
    await Promise.resolve();

    expect(onBridgeFound).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('prompts to re-enter Diagnostics Mode and disables bridge manual tests when lease token is null', async () => {
    const user = userEvent.setup();
    const onReenter = vi.fn();

    render(
      <CommandTestBench
        analysis={bridgeAnalysis}
        manualTests={[]}
        bridgeDiagToken={null}
        onReenterBridgeDiagnostics={onReenter}
        onAddTestResult={() => {}}
        onUpdateObservation={() => {}}
      />
    );

    expect(screen.getByTestId('bridge-lease-required-banner')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Cancel Test \(CT\)/i })).toBeDisabled();

    await user.click(screen.getByRole('button', { name: /Re-enter Diagnostics Mode/i }));
    expect(onReenter).toHaveBeenCalled();
  });
});
