const mongoose = require('mongoose');

const paymentSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    eventId: { type: mongoose.Schema.Types.ObjectId, ref: 'Event', required: true },
    amount: { type: Number, required: true, min: 0 },
    currency: { type: String, default: 'INR' },
    paymentRef: { type: String, required: true, unique: true, index: true },
    status: {
      type: String,
      enum: ['pending', 'success', 'failed', 'consumed'],
      default: 'pending'
    },
    method: { type: String, enum: ['card', 'upi', 'netbanking'], default: 'upi' },
    proofScreenshot: { type: String, default: '' },
    transactionId: { type: String, default: '' },
    reviewNote: { type: String, default: '' },
    reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    reviewedAt: { type: Date, default: null },
    paidAt: { type: Date, default: null },
    ticketId: { type: mongoose.Schema.Types.ObjectId, ref: 'Ticket', default: null }
  },
  { timestamps: true }
);

module.exports = mongoose.model('Payment', paymentSchema);
