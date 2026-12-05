import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import DocumentPreviewModal, {
  detectDocumentKind,
  useDocumentPreview,
  MIN_PREVIEW_LOADING_MS,
} from './DocumentPreviewModal';

function TestHarness({ resolveUrl, onError }) {
  const { preview, openDocument, closeDocument } = useDocumentPreview(resolveUrl, { onError });
  return (
    <>
      <button type="button" onClick={() => openDocument('patient/report.pdf', 'Lab Report')}>
        Open PDF
      </button>
      <button type="button" onClick={() => openDocument('patient/xray.png', 'Chest X-Ray')}>
        Open Image
      </button>
      <DocumentPreviewModal {...preview} onClose={closeDocument} />
    </>
  );
}

describe('DocumentPreviewModal', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('classifies image, pdf, and other document extensions', () => {
    expect(detectDocumentKind('u1/scan.PNG')).toBe('image');
    expect(detectDocumentKind('u1/lab.pdf', 'https://example.test/lab.pdf?token=123')).toBe('pdf');
    expect(detectDocumentKind('u1/notes.docx')).toBe('other');
  });

  it('shows loading state for at least 0.5s before displaying the preview modal content', async () => {
    const resolveUrl = vi.fn().mockResolvedValue('https://example.test/lab.pdf?token=abc');
    render(<TestHarness resolveUrl={resolveUrl} />);

    fireEvent.click(screen.getByText('Open PDF'));

    expect(screen.getByRole('status')).toHaveTextContent('Loading document...');
    expect(screen.queryByTitle('Lab Report')).toBeNull();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(MIN_PREVIEW_LOADING_MS - 1);
    });
    expect(screen.getByRole('status')).toBeInTheDocument();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    expect(screen.queryByRole('status')).toBeNull();
    const frame = screen.getByTitle('Lab Report');
    expect(frame.tagName).toBe('IFRAME');
    expect(frame).toHaveAttribute('src', 'https://example.test/lab.pdf?token=abc');
  });

  it('renders image previews inline and shows errors cleanly inside the modal', async () => {
    const resolveUrl = vi.fn()
      .mockResolvedValueOnce('https://example.test/xray.png?token=1')
      .mockRejectedValueOnce(new Error('Permission denied'));

    render(<TestHarness resolveUrl={resolveUrl} onError={(err) => err?.message} />);

    fireEvent.click(screen.getByText('Open Image'));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(MIN_PREVIEW_LOADING_MS);
    });
    const img = screen.getByAltText('Chest X-Ray');
    expect(img).toHaveAttribute('src', 'https://example.test/xray.png?token=1');

    fireEvent.click(screen.getByLabelText('Close document preview'));
    expect(screen.queryByAltText('Chest X-Ray')).toBeNull();

    fireEvent.click(screen.getByText('Open PDF'));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(MIN_PREVIEW_LOADING_MS);
    });
    expect(screen.getByText('Permission denied')).toBeInTheDocument();
  });
});
