const QRCode = require('qrcode');
const { createCheckInToken } = require('./checkInToken');

/**
 * Builds QR payload + image URL for a ticket.
 * Payload shape is intentionally strict for check-in validation.
 */
const generateTicketQr = async ({ ticketId, userId, eventId, entryCode, attendeeDetails, registeredEvents }) => {
  const qrPayloadObject = {
    ticketId,
    userId,
    eventId,
    entryCode,
    checkInStatus: 'not-checked-in',
    attendeeDetails,
    registeredEvents
  };

  // IMPORTANT:
  // The QR code encodes a URL so mobile camera/Google opens a check-in page.
  // Admin scanner still works because it can extract ticketId from the URL.
  const clientUrl = (process.env.CLIENT_URL || '').replace(/\/$/, '');
  const token = createCheckInToken(ticketId);
  const qrPayload = clientUrl ? `${clientUrl}/check-in/${ticketId}?t=${token}` : JSON.stringify(qrPayloadObject);
  const qrCodeImageUrl = await QRCode.toDataURL(qrPayload, {
    errorCorrectionLevel: 'L',
    margin: 2,
    width: 520
  });

  return {
    qrPayloadObject,
    qrPayload,
    qrCodeImageUrl
  };
};

module.exports = generateTicketQr;
