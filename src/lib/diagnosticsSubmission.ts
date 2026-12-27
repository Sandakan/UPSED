import { openUrl } from '@tauri-apps/plugin-opener';
import { DIAGNOSTICS_ISSUE_URL } from './repo';
import { api } from './tauri';
import type { RenderedDiagnosticsReport } from './types';

export const GITHUB_URL_MAX_LEN = 4000;
export const MAILTO_URL_MAX_LEN = 1500;

export interface BuiltSubmissionUrl {
  url: string;
  bodyTruncated: boolean;
}

const TRUNCATED_GITHUB_NOTICE =
  'The full diagnostics report was too long to pre-fill in the URL. It has been copied to your clipboard — please paste it below before submitting.';

const TRUNCATED_MAILTO_NOTICE =
  'The full diagnostics report was too long to pre-fill in the email link. It has been copied to your clipboard (or you can attach an exported .md/.json file) — please paste it below before sending.';

/**
 * Builds a pre-filled GitHub New Issue URL targeting `.github/ISSUE_TEMPLATE/ups-diagnostics.yml`.
 * Falls back to a concise clipboard-paste instruction when URL length exceeds `GITHUB_URL_MAX_LEN`.
 */
export function buildGitHubIssueUrl(report: RenderedDiagnosticsReport): BuiltSubmissionUrl {
  const params = new URLSearchParams({
    template: 'ups-diagnostics.yml',
    labels: 'device-compatibility,diagnostics',
    title: report.title,
    report: report.markdown,
  });
  const fullUrl = `${DIAGNOSTICS_ISSUE_URL}?${params.toString()}`;
  if (fullUrl.length <= GITHUB_URL_MAX_LEN) {
    return { url: fullUrl, bodyTruncated: false };
  }

  const fallbackParams = new URLSearchParams({
    template: 'ups-diagnostics.yml',
    labels: 'device-compatibility,diagnostics',
    title: report.title,
    report: TRUNCATED_GITHUB_NOTICE,
  });
  return {
    url: `${DIAGNOSTICS_ISSUE_URL}?${fallbackParams.toString()}`,
    bodyTruncated: true,
  };
}

/**
 * Builds a pre-filled `mailto:` URL addressed to the repository support email.
 * Falls back to a concise clipboard-paste / file-attachment notice when exceeding `MAILTO_URL_MAX_LEN`.
 */
export function buildMailtoUrl(email: string, report: RenderedDiagnosticsReport): BuiltSubmissionUrl {
  const subject = encodeURIComponent(report.title);
  const fullBody = encodeURIComponent(report.markdown);
  const fullUrl = `mailto:${email}?subject=${subject}&body=${fullBody}`;
  if (fullUrl.length <= MAILTO_URL_MAX_LEN) {
    return { url: fullUrl, bodyTruncated: false };
  }

  const shortBody = encodeURIComponent(TRUNCATED_MAILTO_NOTICE);
  return {
    url: `mailto:${email}?subject=${subject}&body=${shortBody}`,
    bodyTruncated: true,
  };
}

/**
 * Opens an external URL (`https://` or `mailto:`) via `@tauri-apps/plugin-opener`.
 */
export async function openExternalLink(url: string): Promise<void> {
  await openUrl(url);
}

/**
 * Exports a rendered diagnostics report as a Markdown or JSON file via the native save dialog.
 */
export async function exportReportFile(
  content: string,
  format: 'md' | 'json'
): Promise<string | null> {
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const defaultFilename = `upsed-diagnostics-${timestamp}.${format}`;
  const filterName = format === 'json' ? 'JSON Diagnostics Report' : 'Markdown Diagnostics Report';
  const bytes = new TextEncoder().encode(content);
  return api.saveFileWithDialog(defaultFilename, filterName, [format], bytes);
}
