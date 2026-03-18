const mongoose = require('mongoose');
const Ticket = require('../models/Ticket');
const Event = require('../models/Event');
const Payment = require('../models/Payment');
const generateTicketQr = require('../utils/generateTicketQr');
const { verifyCheckInToken } = require('../utils/checkInToken');

const createEntryCode = () => String(Math.floor(1000 + Math.random() * 9000));

const getUniqueEntryCode = async () => {
  for (let attempt = 0; attempt < 25; attempt += 1) {
    const entryCode = createEntryCode();
    const exists = await Ticket.exists({ entryCode, checkInStatus: 'not-checked-in' });
    if (!exists) return entryCode;
  }
  return createEntryCode();
};

const createPaymentRef = () => `PAY_${Date.now()}_${Math.floor(100000 + Math.random() * 900000)}`;

const submitPaymentProof = async (req, res, next) => {
  try {
    const { eventId, proofScreenshot, transactionId = '' } = req.body;

    if (!eventId || !mongoose.Types.ObjectId.isValid(eventId)) {
      return res.status(400).json({ success: false, message: 'Valid eventId is required' });
    }
    if (!proofScreenshot) {
      return res.status(400).json({ success: false, message: 'Payment screenshot is required' });
    }

    const event = await Event.findById(eventId).select('title price gpayQrImage');
    if (!event) {
      return res.status(404).json({ success: false, message: 'Event not found' });
    }
    if (!event.gpayQrImage) {
      return res.status(400).json({ success: false, message: 'Organizer payment QR not available for this event' });
    }

    const existingTicket = await Ticket.findOne({ userId: req.user._id, eventId });
    if (existingTicket) {
      return res.status(400).json({ success: false, message: 'Ticket already booked for this event' });
    }

    const latestPayment = await Payment.findOne({ userId: req.user._id, eventId }).sort({ createdAt: -1 });
    if (latestPayment?.status === 'pending') {
      return res.status(400).json({
        success: false,
        message: 'Payment proof already submitted. Await admin verification',
        paymentRef: latestPayment.paymentRef,
        status: latestPayment.status
      });
    }

    if (latestPayment?.status === 'success' || latestPayment?.status === 'consumed') {
      return res.status(200).json({
        success: true,
        message: 'Payment already verified',
        payment: {
          paymentRef: latestPayment.paymentRef,
          amount: latestPayment.amount,
          currency: latestPayment.currency,
          eventTitle: event.title,
          status: latestPayment.status
        }
      });
    }

    const payment = await Payment.create({
      userId: req.user._id,
      eventId,
      amount: Number(event.price || 0),
      method: 'upi',
      paymentRef: createPaymentRef(),
      status: 'pending',
      proofScreenshot,
      transactionId
    });

    return res.status(201).json({
      success: true,
      message: 'Payment proof submitted. Waiting for admin verification',
      payment: {
        paymentRef: payment.paymentRef,
        amount: payment.amount,
        currency: payment.currency,
        eventTitle: event.title,
        status: payment.status
      }
    });
  } catch (error) {
    next(error);
  }
};

const getMyPaymentStatus = async (req, res, next) => {
  try {
    const { eventId } = req.params;
    if (!eventId || !mongoose.Types.ObjectId.isValid(eventId)) {
      return res.status(400).json({ success: false, message: 'Valid eventId is required' });
    }

    const payment = await Payment.findOne({ userId: req.user._id, eventId }).sort({ createdAt: -1 });
    if (!payment) {
      return res.status(404).json({ success: false, message: 'Payment not found' });
    }

    return res.json({
      success: true,
      payment: {
        paymentRef: payment.paymentRef,
        status: payment.status,
        amount: payment.amount,
        reviewNote: payment.reviewNote || ''
      }
    });
  } catch (error) {
    next(error);
  }
};

const getPendingPaymentsForAdmin = async (req, res, next) => {
  try {
    const { eventId } = req.query;
    const filter = { status: 'pending' };
    if (eventId && mongoose.Types.ObjectId.isValid(eventId)) {
      filter.eventId = eventId;
    }

    const payments = await Payment.find(filter)
      .sort({ createdAt: 1 })
      .populate('userId', 'name email')
      .populate('eventId', 'title date location price')
      .select('paymentRef amount currency method proofScreenshot transactionId status createdAt userId eventId');

    return res.json({ success: true, payments });
  } catch (error) {
    next(error);
  }
};

const verifyPaymentByAdmin = async (req, res, next) => {
  try {
    const { paymentRef, action, reviewNote = '' } = req.body;
    if (!paymentRef) {
      return res.status(400).json({ success: false, message: 'paymentRef is required' });
    }
    if (!['approve', 'reject'].includes(action)) {
      return res.status(400).json({ success: false, message: 'action must be approve or reject' });
    }

    const payment = await Payment.findOne({ paymentRef });
    if (!payment) {
      return res.status(404).json({ success: false, message: 'Payment not found' });
    }
    if (payment.status === 'consumed') {
      return res.status(400).json({ success: false, message: 'Payment already used for booking' });
    }

    payment.status = action === 'approve' ? 'success' : 'failed';
    payment.reviewNote = reviewNote;
    payment.reviewedBy = req.user._id;
    payment.reviewedAt = new Date();
    payment.paidAt = action === 'approve' ? new Date() : null;

    await payment.save();

    return res.json({
      success: true,
      message: action === 'approve' ? 'Payment approved' : 'Payment rejected',
      paymentRef: payment.paymentRef,
      status: payment.status
    });
  } catch (error) {
    next(error);
  }
};

const purchaseTicket = async (req, res, next) => {
  try {
    const { eventId, registrationDetails, paymentRef } = req.body;

    if (!registrationDetails) {
      return res.status(400).json({ success: false, message: 'Registration details are required' });
    }

    const requiredFields = ['fullName', 'phone', 'age', 'gender', 'govIdType', 'govIdNumber'];
    const missingField = requiredFields.find((field) => !registrationDetails[field]);
    if (missingField) {
      return res.status(400).json({ success: false, message: `${missingField} is required` });
    }

    const event = await Event.findById(eventId);
    if (!event) {
      res.status(404);
      return next(new Error('Event not found'));
    }

    if (!paymentRef) {
      return res.status(400).json({ success: false, message: 'Payment is required before booking' });
    }

    const payment = await Payment.findOne({ paymentRef, userId: req.user._id, eventId });
    if (!payment) {
      return res.status(400).json({ success: false, message: 'Invalid payment reference' });
    }

    if (payment.status !== 'success') {
      return res.status(400).json({ success: false, message: 'Payment not completed' });
    }

    if (Number(payment.amount) !== Number(event.price || 0)) {
      return res.status(400).json({ success: false, message: 'Payment amount mismatch' });
    }

    const exists = await Ticket.findOne({ userId: req.user._id, eventId });
    if (exists) {
      res.status(400);
      return next(new Error('Ticket already exists for this event'));
    }

    // Create ticket id first so QR payload can include ticketId as required.
    const ticketId = new mongoose.Types.ObjectId();

    const attendeeDetails = {
      fullName: registrationDetails.fullName,
      phone: registrationDetails.phone,
      email: registrationDetails.email || req.user.email,
      govIdType: registrationDetails.govIdType,
      govIdNumberLast4: registrationDetails.govIdNumber.slice(-4)
    };

    const previousTickets = await Ticket.find({ userId: req.user._id })
      .populate('eventId', 'title date')
      .select('eventId')
      .lean();

    const registeredEvents = previousTickets
      .filter((ticket) => ticket.eventId)
      .map((ticket) => ({
        eventId: ticket.eventId._id.toString(),
        title: ticket.eventId.title,
        date: new Date(ticket.eventId.date).toISOString()
      }));

    registeredEvents.push({
      eventId: event._id.toString(),
      title: event.title,
      date: new Date(event.date).toISOString()
    });

    const entryCode = await getUniqueEntryCode();

    const { qrPayloadObject, qrCodeImageUrl } = await generateTicketQr({
      ticketId: ticketId.toString(),
      userId: req.user._id.toString(),
      eventId: event._id.toString(),
      entryCode,
      attendeeDetails,
      registeredEvents
    });

    const ticket = await Ticket.create({
      _id: ticketId,
      userId: req.user._id,
      eventId,
      registrationDetails: {
        ...registrationDetails,
        email: registrationDetails.email || req.user.email
      },
      qrCode: qrCodeImageUrl,
      qrData: qrPayloadObject,
      entryCode,
      checkInStatus: 'not-checked-in'
    });

    payment.status = 'consumed';
    payment.ticketId = ticket._id;
    await payment.save();

    await Event.findByIdAndUpdate(eventId, { $inc: { attendeesCount: 1 } });

    const populatedTicket = await Ticket.findById(ticket._id)
      .populate('eventId', 'title date location imageUrl')
      .populate('userId', 'name email');

    res.status(201).json({ success: true, ticket: populatedTicket });
  } catch (error) {
    next(error);
  }
};

const getMyTickets = async (req, res, next) => {
  try {
    const tickets = await Ticket.find({ userId: req.user._id })
      .populate('eventId', 'title date location imageUrl category')
      .sort({ createdAt: -1 });

    res.json({ success: true, tickets });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /check-in
 * Accepts ticketId and performs one-time check-in validation.
 */
const checkInTicket = async (req, res, next) => {
  try {
    const { ticketId } = req.body;
    const entryCode = String(req.body?.entryCode || '').trim();
    const hasTicketId = Boolean(ticketId);
    const hasEntryCode = /^\d{4}$/.test(entryCode);

    if (!hasTicketId && !hasEntryCode) {
      return res.status(400).json({ success: false, message: 'Provide valid ticketId or 4-digit entryCode' });
    }

    if (hasTicketId && !mongoose.Types.ObjectId.isValid(ticketId)) {
      return res.status(400).json({ success: false, message: 'Invalid ticketId' });
    }

    const targetFilter = hasTicketId
      ? { _id: ticketId, checkInStatus: 'not-checked-in' }
      : { entryCode, checkInStatus: 'not-checked-in' };

    const updatedTicket = await Ticket.findOneAndUpdate(
      targetFilter,
      {
        $set: {
          checkInStatus: 'checked-in',
          'qrData.checkInStatus': 'checked-in',
          checkedInAt: new Date()
        }
      },
      { new: true, sort: { createdAt: -1 } }
    )
      .populate('eventId', 'title date location imageUrl')
      .populate('userId', 'name email');

    if (updatedTicket) {
      return res.json({
        success: true,
        message: 'Entry Allowed',
        ticket: updatedTicket
      });
    }

    const existingTicketQuery = hasTicketId
      ? Ticket.findById(ticketId)
      : Ticket.findOne({ entryCode }).sort({ createdAt: -1 });

    const existingTicket = await existingTicketQuery
      .populate('eventId', 'title date location imageUrl')
      .populate('userId', 'name email');

    if (!existingTicket) {
      return res.status(404).json({ success: false, message: hasTicketId ? 'Invalid Ticket' : 'Invalid Code' });
    }

    return res.status(200).json({
      success: false,
      message: 'Already Used',
      ticket: existingTicket
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /public/:ticketId/status?t=...
 * Lightweight status endpoint for QR-opened check-in page.
 */
const getPublicTicketStatus = async (req, res, next) => {
  try {
    const { ticketId } = req.params;
    const token = req.query.t || req.query.token;

    if (!ticketId || !mongoose.Types.ObjectId.isValid(ticketId)) {
      return res.status(400).json({ success: false, message: 'Invalid ticketId' });
    }
    if (!verifyCheckInToken(ticketId, token)) {
      return res.status(401).json({ success: false, message: 'Invalid token' });
    }

    const ticket = await Ticket.findById(ticketId)
      .populate('eventId', 'title date location imageUrl')
      .select('checkInStatus qrData eventId createdAt');

    if (!ticket) {
      return res.status(404).json({ success: false, message: 'Invalid Ticket' });
    }

    // Do not allow check-in after event date.
    if (ticket.eventId?.date && new Date() > new Date(ticket.eventId.date)) {
      return res.status(400).json({ success: false, message: 'Event has already ended' });
    }

    return res.json({
      success: true,
      ticket: {
        _id: ticket._id,
        checkInStatus: ticket.checkInStatus,
        attendeeDetails: ticket.qrData?.attendeeDetails,
        event: ticket.eventId
      }
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /public/:ticketId/check-in  { token }
 * One-time check-in without admin auth (secured by token in QR URL).
 */
const publicCheckInTicket = async (req, res, next) => {
  try {
    const { ticketId } = req.params;
    const token = req.body?.token || req.body?.t || req.query?.t;

    if (!ticketId || !mongoose.Types.ObjectId.isValid(ticketId)) {
      return res.status(400).json({ success: false, message: 'Invalid ticketId' });
    }
    if (!verifyCheckInToken(ticketId, token)) {
      return res.status(401).json({ success: false, message: 'Invalid token' });
    }

    const ticket = await Ticket.findById(ticketId).populate('eventId', 'title date');
    if (!ticket) {
      return res.status(404).json({ success: false, message: 'Invalid Ticket' });
    }
    if (ticket.eventId?.date && new Date() > new Date(ticket.eventId.date)) {
      return res.status(400).json({ success: false, message: 'Event has already ended' });
    }

    const updatedTicket = await Ticket.findOneAndUpdate(
      { _id: ticketId, checkInStatus: 'not-checked-in' },
      {
        $set: {
          checkInStatus: 'checked-in',
          'qrData.checkInStatus': 'checked-in',
          checkedInAt: new Date()
        }
      },
      { new: true }
    )
      .populate('eventId', 'title date location imageUrl')
      .populate('userId', 'name email');

    if (updatedTicket) {
      return res.json({
        success: true,
        message: 'Entry Allowed',
        ticket: updatedTicket
      });
    }

    const existingTicket = await Ticket.findById(ticketId)
      .populate('eventId', 'title date location imageUrl')
      .populate('userId', 'name email');

    if (!existingTicket) {
      return res.status(404).json({ success: false, message: 'Invalid Ticket' });
    }

    return res.status(200).json({
      success: false,
      message: 'Already Used',
      ticket: existingTicket
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /offline/check-ins
 * Body: { entries: [{ ticketId, scannedAt }] }
 * Applies check-ins for not-yet-checked tickets. Ignores invalid/duplicate ones.
 */
const syncOfflineCheckIns = async (req, res, next) => {
  try {
    const entries = Array.isArray(req.body?.entries) ? req.body.entries : [];
    if (!entries.length) {
      return res.status(400).json({ success: false, message: 'No check-ins to sync' });
    }

    const now = new Date();
    const results = [];

    // Process sequentially to keep it simple and safe.
    // Each entry: mark ticket as checked-in if not already and event not ended.
    // scannedAt is stored only if earlier than now.
    // This endpoint is admin-only (see routes).
    /* eslint-disable no-restricted-syntax */
    for (const entry of entries) {
      const ticketId = entry.ticketId;
      if (!ticketId || !mongoose.Types.ObjectId.isValid(ticketId)) {
        results.push({ ticketId, status: 'invalid-id' });
        // eslint-disable-next-line no-continue
        continue;
      }

      const ticket = await Ticket.findById(ticketId).populate('eventId', 'date');
      if (!ticket) {
        results.push({ ticketId, status: 'not-found' });
        // eslint-disable-next-line no-continue
        continue;
      }

      if (ticket.eventId?.date && now > new Date(ticket.eventId.date)) {
        results.push({ ticketId, status: 'event-ended' });
        // eslint-disable-next-line no-continue
        continue;
      }

      if (ticket.checkInStatus === 'checked-in') {
        results.push({ ticketId, status: 'already-checked-in' });
        // eslint-disable-next-line no-continue
        continue;
      }

      const scannedAt = entry.scannedAt ? new Date(entry.scannedAt) : now;
      const effectiveCheckedInAt = scannedAt > now ? now : scannedAt;

      await Ticket.updateOne(
        { _id: ticketId, checkInStatus: 'not-checked-in' },
        {
          $set: {
            checkInStatus: 'checked-in',
            'qrData.checkInStatus': 'checked-in',
            checkedInAt: effectiveCheckedInAt
          }
        }
      );

      results.push({ ticketId, status: 'checked-in' });
    }
    /* eslint-enable no-restricted-syntax */

    return res.json({ success: true, results });
  } catch (error) {
    next(error);
  }
};

/**
 * Backward-compatible endpoint for older frontend that sends raw qrPayload.
 */
const verifyTicket = async (req, res, next) => {
  try {
    const { qrPayload } = req.body;

    let parsed;
    try {
      parsed = JSON.parse(qrPayload);
    } catch {
      res.status(400);
      return next(new Error('Invalid QR payload'));
    }

    req.body.ticketId = parsed.ticketId;
    return checkInTicket(req, res, next);
  } catch (error) {
    next(error);
  }
};

module.exports = {
  submitPaymentProof,
  getMyPaymentStatus,
  getPendingPaymentsForAdmin,
  verifyPaymentByAdmin,
  purchaseTicket,
  getMyTickets,
  verifyTicket,
  checkInTicket,
  getPublicTicketStatus,
  publicCheckInTicket,
  syncOfflineCheckIns
};
