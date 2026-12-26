import { describe, expect, it } from 'vitest';
import {
  buildGitHubIssueUrl,
  buildMailtoUrl,
  GITHUB_URL_MAX_LEN,
  MAILTO_URL_MAX_LEN,
} from '../diagnosticsSubmission';
import type { RenderedDiagnosticsReport } from '../types';

function makeReport(markdown: string): RenderedDiagnosticsReport {
  return {
    title: '[Diagnostics] Mustek 1000VA (Confirmed, P00)',
    markdown,
    json: '{}',
    included_sections: ['Identification Summary'],
    redacted_fields: ['Hardware Serial Number (QID)'],
  };
}

describe('diagnosticsSubmission URL builders', () => {
  it('builds a full pre-filled GitHub Issue URL when within length budget', () => {
    const built = buildGitHubIssueUrl(makeReport('## Summary\n\nAll good'));
    expect(built.bodyTruncated).toBe(false);
    expect(built.url).toContain('github.com/Sandakan/UPSED/issues/new?');
    expect(built.url).toContain('template=ups-diagnostics.yml');
    expect(built.url).toContain('report=');
    expect(built.url).not.toContain('&body=');
    expect(built.url).toContain('All+good');
    expect(built.url.length).toBeLessThanOrEqual(GITHUB_URL_MAX_LEN);
  });

  it('truncates GitHub Issue URL body safely when report exceeds limit', () => {
    const huge = 'X'.repeat(GITHUB_URL_MAX_LEN + 1000);
    const built = buildGitHubIssueUrl(makeReport(huge));
    expect(built.bodyTruncated).toBe(true);
    expect(built.url.length).toBeLessThan(GITHUB_URL_MAX_LEN);
    expect(built.url).toContain('report=');
    expect(built.url).not.toContain('&body=');
    expect(built.url).toContain('copied+to+your+clipboard');
  });

  it('builds mailto URL and truncates cleanly past MAILTO_URL_MAX_LEN', () => {
    const shortMail = buildMailtoUrl('sandakannipunajith+upsed@gmail.com', makeReport('Short body'));
    expect(shortMail.bodyTruncated).toBe(false);
    expect(shortMail.url).toContain('mailto:sandakannipunajith+upsed@gmail.com?');
    expect(shortMail.url).toContain('Short%20body');

    const longMail = buildMailtoUrl(
      'sandakannipunajith+upsed@gmail.com',
      makeReport('Y'.repeat(MAILTO_URL_MAX_LEN + 500))
    );
    expect(longMail.bodyTruncated).toBe(true);
    expect(longMail.url.length).toBeLessThan(MAILTO_URL_MAX_LEN);
    expect(longMail.url).toContain('clipboard');
  });
});
