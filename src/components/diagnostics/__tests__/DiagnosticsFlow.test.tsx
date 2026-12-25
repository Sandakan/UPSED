import React from 'react';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { CandidateInventoryStep } from '../CandidateInventoryStep';
import { PlugUnplugAssistant } from '../PlugUnplugAssistant';
import { CommandTestBench } from '../CommandTestBench';
import { ReportPreviewStep } from '../ReportPreviewStep';
import type {
  DeviceCandidate,
  DiagnosticAnalysis,
  ManualStageTestEntry,
} from '../../../lib/types';

const mockRunStageCmd = vi.fn();
const mockRenderReport = vi.fn();
const mockSaveFile = vi.fn();
const mockOpenUrl = vi.fn();
const mockRequireAuth = vi.fn((fn: () => void | Promise<void>) => Promise.resolve(fn()));
const mockRequireFreshAuth = vi.fn((fn: () => void | Promise<void>) => Promise.resolve(fn()));

vi.mock('../../../lib/tauri', () => ({
  api: {
    runDiagnosticStageCommand: (...args: unknown[]) => mockRunStageCmd(...args),
    renderDiagnosticsReport: (...args: unknown[]) => mockRenderReport(...args),
    saveFileWithDialog: (...args: unknown[]) => mockSaveFile(...args),
  },
}));

vi.mock('@tauri-apps/plugin-opener', () => ({
  openUrl: (...args: unknown[]) => mockOpenUrl(...args),
}));

vi.mock('../../../lib/auth', () => ({
  useAuth: () => ({
    status: {
      configured: true,
      authenticated: true,
      username: 'tester',
      os_auth_available: true,
      auth_method: 'os_native',
      provider_name: 'Mock Auth',
    },
    requireAuth: mockRequireAuth,
    requireFreshAuth: mockRequireFreshAuth,
  }),
}));

const upsCandidate: DeviceCandidate = {
  candidate_id: 'hid:USB:0665:5161:ABC',
  transport: 'UsbHid',
  port_name: 'USB:0665:5161:ABC',
  display_label: 'Voltronic USB UPS',
  vid: 0x0665,
  pid: 0x5161,
  manufacturer: 'Voltronic',
  product: 'USB UPS',
  hid_usage_page: 0x0084,
  hid_usage: 0x0004,
  hid_interface: 0,
  serial_port_kind: null,
  confidence: 'Likely',
  is_likely_ups: true,
  match_reasons: ['Known UPS Vendor ID (0x0665)'],
  is_actively_connected: false,
  confirmed_protocol_id: null,
  has_usb_serial: false,
};

const otherCandidate: DeviceCandidate = {
  candidate_id: 'serial:COM9',
  transport: 'Serial',
  port_name: 'COM9',
  display_label: 'Bluetooth Serial Port',
  confidence: 'Unidentified',
  is_likely_ups: false,
  match_reasons: ['Bluetooth serial interface'],
  is_actively_connected: false,
  has_usb_serial: false,
};

const sampleAnalysis: DiagnosticAnalysis = {
  candidate: upsCandidate,
  identification_status: 'Confirmed',
  status_explanation: 'Confirmed Voltronic UPS (protocol P01).',
  baud_rates_tried: [],
  baud_rate_used: null,
  confirmed_protocol_id: '01',
  firmware_version: '00072.10',
  model_name: 'WPHVT1K0',
  manufacturer_reported: null,
  hardware_signature: 'P01:24V:1000VA',
  serial_number_detected: true,
  raw_serial_number: 'SECRET1234',
  capabilities: {
    protocol_id: 'P01',
    supports_qpigs: true,
    supports_qpiws: true,
    supports_outlets: true,
    supports_bypass_control: true,
    supports_deep_battery_test: true,
    supports_modbus: false,
  },
  readback_values: {
    bypass_high_v: 264,
    bypass_low_v: 180,
    alarm_enabled: false,
  },
  queries: [],
  app_version: '0.5.0',
  os_name: 'linux',
  os_arch: 'x86_64',
  generated_at_utc: '2026-12-25T16:00:00Z',
};

describe('Diagnostics UI components', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRenderReport.mockImplementation(async (_a, _m, opts) => ({
      title: '[Diagnostics] WPHVT1K0 (Confirmed, P01)',
      markdown: opts.include_serial_number ? 'SERIAL=SECRET1234' : 'SERIAL=[REDACTED]',
      json: JSON.stringify({ include_serial_number: opts.include_serial_number }),
      included_sections: ['Identification Summary'],
      redacted_fields: opts.include_serial_number ? [] : ['Hardware Serial Number (QID)'],
    }));
  });

  it('groups likely candidates separately from collapsible Other Devices and warns on selection', async () => {
    const user = userEvent.setup();
    const Wrapper: React.FC = () => {
      const [sel, setSel] = React.useState<DeviceCandidate | null>(null);
      return (
        <CandidateInventoryStep
          candidates={[upsCandidate, otherCandidate]}
          removedCandidates={[]}
          changeMap={{}}
          selectedCandidate={sel}
          isRefreshing={false}
          isAnalyzing={false}
          error={null}
          onRefresh={() => {}}
          onSelect={setSel}
          onAnalyze={() => {}}
        />
      );
    };
    render(<Wrapper />);

    expect(screen.getByText('Voltronic USB UPS')).toBeInTheDocument();
    expect(screen.queryByText('Bluetooth Serial Port')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Other Devices \(1\)/i }));
    await user.click(screen.getByText('Bluetooth Serial Port'));

    expect(screen.getByRole('alert')).toHaveTextContent(/does not match known UPS metadata/i);
  });

  it('guides unplug -> replug detection and pinpoints the returned device', async () => {
    const user = userEvent.setup();
    const onPinpointed = vi.fn();
    const { rerender } = render(
      <PlugUnplugAssistant
        isOpen={true}
        candidates={[upsCandidate, otherCandidate]}
        onClose={() => {}}
        onPinpointed={onPinpointed}
      />
    );

    await user.click(screen.getByText(/Unplug & Replug/i));
    expect(screen.getByText(/Please unplug your UPS cable now/i)).toBeInTheDocument();

    // Unplug UPS
    rerender(
      <PlugUnplugAssistant
        isOpen={true}
        candidates={[otherCandidate]}
        onClose={() => {}}
        onPinpointed={onPinpointed}
      />
    );
    expect(screen.getByText(/Detected unplug/i)).toBeInTheDocument();

    // Replug UPS
    rerender(
      <PlugUnplugAssistant
        isOpen={true}
        candidates={[upsCandidate, otherCandidate]}
        onClose={() => {}}
        onPinpointed={onPinpointed}
      />
    );
    expect(screen.getByText(/UPS candidate pinpointed/i)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Select This Device/i }));
    expect(onPinpointed).toHaveBeenCalledWith(upsCandidate);
  });

  it('runs Stage T3 with read-back pre-fill and enforces T4 opt-in + checklist + typed confirmation', async () => {
    const user = userEvent.setup();
    const onAdd = vi.fn();
    const fakeEntry: ManualStageTestEntry = {
      id: 't3-1',
      stage: 'T3ConfigWrite',
      command_code: 'PHV264',
      command_name: 'Set Bypass High Voltage',
      parameter_summary: '264 V',
      protocol_override_used: false,
      outcome: 'Supported',
      duration_ms: 20,
      executed_at_utc: '2026-12-25T16:00:00Z',
      observation: 'NotRecorded',
      observation_note: null,
    };
    mockRunStageCmd.mockResolvedValue(fakeEntry);

    render(
      <CommandTestBench
        analysis={sampleAnalysis}
        manualTests={[]}
        onAddTestResult={onAdd}
        onUpdateObservation={() => {}}
      />
    );

    // Stage T3 pre-fills 264 from readback_values
    await user.click(screen.getByRole('button', { name: 'Stage T3' }));
    const phvInput = screen.getByLabelText('Bypass High Voltage Limit') as HTMLInputElement;
    expect(phvInput.value).toBe('264');

    const runButtons = screen.getAllByRole('button', { name: /^Test$/i });
    await user.click(runButtons[0]);
    await user.click(screen.getByRole('button', { name: /Confirm & Send/i }));

    await waitFor(() => {
      expect(mockRequireAuth).toHaveBeenCalled();
      expect(mockRunStageCmd).toHaveBeenCalledWith(
        expect.objectContaining({
          command: { type: 'SetBypassHighVoltage', payload: 264 },
          t4_confirmed: false,
        })
      );
    });
    expect(await screen.findByRole('button', { name: /Restore Previous Value/i })).toBeInTheDocument();

    // Stage T4 hidden until toggled on and checklist checked
    await user.click(screen.getByRole('button', { name: 'Stage T4' }));
    expect(screen.queryByText('Delayed Output Shutdown')).not.toBeInTheDocument();

    await user.click(screen.getByLabelText(/Enable Stage T4 Power Control/i));
    await user.click(screen.getByLabelText(/NO critical equipment/i));
    const t4Buttons = screen.getAllByRole('button', { name: /^Test$/i });
    await user.click(t4Buttons[0]); // CancelShutdown

    await user.type(screen.getByRole('textbox'), 'TEST POWER CONTROL');
    await user.click(screen.getByRole('button', { name: /Execute Stage T4 Test/i }));
    await waitFor(() => {
      expect(mockRequireFreshAuth).toHaveBeenCalled();
      expect(mockRunStageCmd).toHaveBeenLastCalledWith(
        expect.objectContaining({ t4_confirmed: true })
      );
    });
  });

  it('gates submission behind consent, updates preview on redaction toggle, cancels cleanly, and surfaces errors', async () => {
    const user = userEvent.setup();
    const onCancel = vi.fn();
    mockOpenUrl.mockRejectedValueOnce(new Error('No browser registered'));

    render(
      <ReportPreviewStep
        analysis={sampleAnalysis}
        manualTests={[]}
        onBack={() => {}}
        onCancel={onCancel}
      />
    );

    await waitFor(() => {
      expect(screen.getByTestId('report-preview-content')).toHaveTextContent('SERIAL=[REDACTED]');
    });

    const ghBtn = screen.getByRole('button', { name: /Open GitHub Issue/i });
    expect(ghBtn).toBeDisabled();

    await user.click(screen.getByLabelText(/Include hardware serial number/i));
    await waitFor(() => {
      expect(screen.getByTestId('report-preview-content')).toHaveTextContent('SERIAL=SECRET1234');
    });

    await user.click(screen.getByLabelText(/consent to sharing/i));
    expect(ghBtn).toBeEnabled();

    await user.click(ghBtn);
    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent(/No browser registered/i);
    });

    await user.click(screen.getByRole('button', { name: /Cancel & Discard/i }));
    expect(onCancel).toHaveBeenCalled();
  });
});
