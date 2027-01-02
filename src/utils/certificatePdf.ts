import { jsPDF } from 'jspdf';
import type { IssuedCertificate } from '../types';

/**
 * Generates and downloads a branded landscape PDF certificate using the existing `jspdf` library.
 * Supports 3 templates: `classic`, `modern`, and `winner_gold`.
 */
export function downloadCertificatePdf(cert: IssuedCertificate): void {
  const doc = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: 'a4',
  });

  const w = doc.internal.pageSize.getWidth();
  const h = doc.internal.pageSize.getHeight();

  const isWinner = cert.template === 'winner_gold' || cert.type === 'winner';
  const isClassic = cert.template === 'classic';
  const accent = isWinner ? [212, 160, 23] : isClassic ? [26, 26, 46] : [66, 133, 244];

  // Background
  doc.setFillColor(isWinner ? 255 : 252, isWinner ? 253 : 253, isWinner ? 245 : 255);
  doc.rect(0, 0, w, h, 'F');

  // Outer & inner decorative border
  doc.setDrawColor(accent[0], accent[1], accent[2]);
  doc.setLineWidth(3);
  doc.rect(10, 10, w - 20, h - 20);
  doc.setLineWidth(0.6);
  doc.rect(14, 14, w - 28, h - 28);

  // Header brand
  doc.setTextColor(accent[0], accent[1], accent[2]);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text('KAIZEN Q EVENTS', w / 2, 32, { align: 'center' });

  // Title
  doc.setTextColor(26, 26, 46);
  doc.setFontSize(34);
  const titleText =
    cert.type === 'winner'
      ? 'CERTIFICATE OF EXCELLENCE'
      : cert.type === 'runner_up'
        ? 'CERTIFICATE OF ACHIEVEMENT'
        : 'CERTIFICATE OF PARTICIPATION';
  doc.text(titleText, w / 2, 56, { align: 'center' });

  // Placement badge
  if (cert.placementLabel && cert.type !== 'participation') {
    doc.setFontSize(13);
    doc.setTextColor(accent[0], accent[1], accent[2]);
    doc.text(cert.placementLabel.toUpperCase(), w / 2, 68, { align: 'center' });
  }

  // Presented to
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(13);
  doc.setTextColor(95, 99, 104);
  doc.text('This certificate is proudly presented to', w / 2, 86, { align: 'center' });

  // Recipient name
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(30);
  doc.setTextColor(26, 26, 46);
  doc.text(cert.recipientName || 'Participant', w / 2, 104, { align: 'center' });

  // Underline
  doc.setDrawColor(accent[0], accent[1], accent[2]);
  doc.setLineWidth(0.8);
  doc.line(w / 2 - 65, 109, w / 2 + 65, 109);

  // Body
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(13);
  doc.setTextColor(60, 64, 67);
  doc.text(
    `for ${cert.type === 'participation' ? 'actively participating in' : 'outstanding performance in'}`,
    w / 2,
    124,
    { align: 'center' }
  );

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(18);
  doc.setTextColor(accent[0], accent[1], accent[2]);
  doc.text(cert.eventTitle || cert.eventId, w / 2, 136, { align: 'center' });

  // Metadata footer
  const issueDate = cert.issuedAt
    ? new Date(cert.issuedAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' })
    : 'Issued by Kaizen Q Events';

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(95, 99, 104);
  doc.text(`Issued On: ${issueDate}`, 28, 174);
  doc.text(`Certificate ID: ${cert.certificateId}`, w / 2, 174, { align: 'center' });
  doc.text('Verify at: kaizenqevents.click/verify', w - 28, 174, { align: 'right' });

  // Signature line
  doc.setDrawColor(160, 160, 160);
  doc.setLineWidth(0.4);
  doc.line(28, 160, 88, 160);
  doc.setFontSize(9);
  doc.text('Authorized Signatory — Kaizen Q Events', 58, 165, { align: 'center' });

  doc.save(`${cert.certificateId}.pdf`);
}
