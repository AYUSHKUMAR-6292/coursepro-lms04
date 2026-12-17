const mongoose = require('mongoose');

const couponSchema = new mongoose.Schema(
  {
    code: { type: String, required: true, unique: true, uppercase: true, trim: true },
    discountType: { type: String, enum: ['percent', 'flat'], default: 'percent' },
    discountValue: { type: Number, required: true, min: 1 },
    isActive: { type: Boolean, default: true },
    usedCount: { type: Number, default: 0 }
  },
  { timestamps: true }
);

const reviewSchema = new mongoose.Schema(
  {
    course: { type: mongoose.Schema.Types.ObjectId, ref: 'Course', required: true },
    student: { type: mongoose.Schema.Types.ObjectId, ref: 'Student', required: true },
    studentName: { type: String, required: true, trim: true },
    studentPhoto: { type: String, default: '' },
    rating: { type: Number, required: true, min: 1, max: 5 },
    comment: { type: String, required: true, trim: true, maxlength: 500 }
  },
  { timestamps: true }
);

reviewSchema.index({ course: 1, student: 1 }, { unique: true });

const doubtSchema = new mongoose.Schema(
  {
    course: { type: mongoose.Schema.Types.ObjectId, ref: 'Course', required: true },
    studentName: { type: String, required: true, trim: true },
    studentPhoto: { type: String, default: '' },
    question: { type: String, required: true, trim: true, maxlength: 800 },
    reply: { type: String, default: '', trim: true },
    repliedBy: { type: String, default: '' },
    repliedAt: { type: Date, default: null }
  },
  { timestamps: true }
);

const Coupon = mongoose.model('Coupon', couponSchema);
const Review = mongoose.model('Review', reviewSchema);
const Doubt = mongoose.model('Doubt', doubtSchema);

module.exports = { Coupon, Review, Doubt };
