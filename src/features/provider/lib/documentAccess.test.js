import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getAuditedDocumentUrl } from './documentAccess';

const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock('@/lib/supabase', () => ({ supabase: { functions: { invoke } } }));

beforeEach(() => invoke.mockReset());

describe('audited provider document links', () => {
  it('requests a fresh server-audited link without supplying actor or timestamp', async () => {
    invoke.mockResolvedValue({ data: { signedUrl: 'https://example.test/file' } });

    await expect(getAuditedDocumentUrl('patient', 'path')).resolves.toBe('https://example.test/file');
    await getAuditedDocumentUrl('patient', 'path');

    expect(invoke).toHaveBeenCalledWith('medical-document-link', {
      body: { patientId: 'patient', filePath: 'path' },
    });
    expect(invoke).toHaveBeenCalledTimes(2);
  });

  it('maps endpoint failures, payload errors, and missing links to user-friendly messages', async () => {
    invoke.mockResolvedValueOnce({ error: new Error('audit unavailable') });
    await expect(getAuditedDocumentUrl('patient', 'path')).rejects.toThrow(
      'Could not open the document right now. Please try again.'
    );

    invoke.mockResolvedValueOnce({ data: { error: 'Document access denied' } });
    await expect(getAuditedDocumentUrl('patient', 'path')).rejects.toThrow(
      "You don't have active patient permission to view this document."
    );

    invoke.mockResolvedValueOnce({ data: {} });
    await expect(getAuditedDocumentUrl('patient', 'path')).rejects.toThrow(
      'Could not open the document right now. Please try again.'
    );
  });

  it('rejects missing inputs before requesting a link', async () => {
    await expect(getAuditedDocumentUrl('', 'path')).rejects.toThrow(
      'This document link appears invalid or unavailable.'
    );
    expect(invoke).not.toHaveBeenCalled();
  });
});
