const mongoose = require('mongoose');

const lessonSchema = new mongoose.Schema({
  title: { type: String, required: true, trim: true },
  videoUrl: { type: String, required: true, trim: true },
  duration: { type: String, default: '15 min', trim: true },
  notes: { type: String, default: '', trim: true }
});

const courseSchema = new mongoose.Schema(
  {
    title: { type: String, required: true, trim: true },
    code: { type: String, required: true, unique: true, trim: true, uppercase: true },
    instructor: { type: String, required: true, trim: true },
    credits: { type: Number, required: true, min: 1, max: 10 },
    category: {
      type: String,
      enum: ['Web Development', 'Data Science & AI', 'Mobile Apps', 'Design', 'Database', 'Other'],
      default: 'Web Development'
    },
    duration: { type: String, default: '3 Months', trim: true },
    fees: { type: Number, default: 0, min: 0 },
    status: {
      type: String,
      enum: ['Active', 'Inactive'],
      default: 'Active'
    },
    thumbnail: { type: String, default: '' },
    description: { type: String, trim: true, default: '' },
    lessons: [lessonSchema]
  },
  { timestamps: true }
);

module.exports = mongoose.model('Course', courseSchema);