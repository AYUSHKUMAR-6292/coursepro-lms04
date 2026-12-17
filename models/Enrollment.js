const mongoose = require('mongoose');

const enrollmentSchema = new mongoose.Schema(
  {
    course: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Course',
      required: true
    },
    student: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Student',
      default: null
    },
    studentName: { type: String, required: true, trim: true },
    email: { type: String, required: true, trim: true, lowercase: true },
    phone: { type: String, required: true, trim: true },
    studentPhoto: { type: String, default: '' },
    amountPaid: { type: Number, default: 0 },
    paymentMethod: {
      type: String,
      enum: ['UPI', 'Card', 'Cash at Institute'],
      default: 'UPI'
    },
    paymentStatus: {
      type: String,
      enum: ['Paid', 'Pending'],
      default: 'Paid'
    },
    receiptNo: { type: String, default: '' },
    completedLessons: [{ type: String }],
    certificateId: { type: String, default: '' },
    completedAt: { type: Date, default: null }
  },
  { timestamps: true }
);

enrollmentSchema.index({ course: 1, email: 1 }, { unique: true });

module.exports = mongoose.model('Enrollment', enrollmentSchema);
