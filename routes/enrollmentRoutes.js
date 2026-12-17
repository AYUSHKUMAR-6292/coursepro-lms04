const express = require('express');
const fs = require('fs');
const path = require('path');
const router = express.Router();

const Course = require('../models/Course');
const Enrollment = require('../models/Enrollment');
const { isAdmin } = require('../middleware/auth');
const { uploadStudentPhoto } = require('../middleware/upload');

function deleteImageFile(imgPath) {
  if (!imgPath) return;
  const fullPath = path.join(__dirname, '..', 'public', imgPath);
  if (fs.existsSync(fullPath)) {
    fs.unlink(fullPath, () => {});
  }
}

function escapeCsv(value) {
  const str = String(value ?? '');
  return `"${str.replace(/"/g, '""')}"`;
}

// EXPORT ENROLLMENTS CSV (Admin Only)
router.get('/export', isAdmin, async (req, res) => {
  try {
    const enrollments = await Enrollment.find()
      .populate('course', 'code title')
      .sort({ createdAt: -1 });

    const headers = ['Student Name', 'Email', 'Phone', 'Course Code', 'Course Title', 'Enrolled Date'];
    const rows = enrollments.map((e) => [
      e.studentName,
      e.email,
      e.phone,
      e.course ? e.course.code : 'N/A',
      e.course ? e.course.title : 'Deleted Course',
      new Date(e.createdAt).toLocaleDateString('en-IN')
    ]);

    const csvContent =
      '\uFEFF' + [headers, ...rows].map((row) => row.map(escapeCsv).join(',')).join('\r\n');

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="enrollments.csv"');
    res.send(csvContent);
  } catch (err) {
    req.session.flash = { type: 'danger', message: 'CSV export failed: ' + err.message };
    res.redirect('/enrollments');
  }
});

// ADMIN: List all student enrollments
router.get('/', isAdmin, async (req, res) => {
  try {
    const { search = '', courseId = '' } = req.query;
    const filter = {};

    if (courseId) filter.course = courseId;
    if (search.trim()) {
      const safeText = search.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const regex = new RegExp(safeText, 'i');
      filter.$or = [{ studentName: regex }, { email: regex }, { phone: regex }];
    }

    const [enrollments, courses] = await Promise.all([
      Enrollment.find(filter).populate('course', 'code title').sort({ createdAt: -1 }),
      Course.find().sort({ title: 1 })
    ]);

    res.render('enrollments', {
      enrollments,
      courses,
      query: { search, courseId }
    });
  } catch (err) {
    req.session.flash = { type: 'danger', message: 'Error loading enrollments: ' + err.message };
    res.redirect('/courses');
  }
});

// PUBLIC: Enroll a student with photo upload
router.post('/:courseId', uploadStudentPhoto, async (req, res) => {
  try {
    const course = await Course.findById(req.params.courseId);
    if (!course) {
      if (req.file) deleteImageFile(`/uploads/${req.file.filename}`);
      req.session.flash = { type: 'danger', message: 'Course nahi mila.' };
      return res.redirect('/courses');
    }
    if ((course.status || 'Active') !== 'Active') {
      if (req.file) deleteImageFile(`/uploads/${req.file.filename}`);
      req.session.flash = { type: 'warning', message: 'Is course mein abhi enrollment band hai.' };
      return res.redirect(`/courses/view/${course._id}`);
    }

    await Enrollment.create({
      course: course._id,
      studentName: req.body.studentName,
      email: req.body.email,
      phone: req.body.phone,
      studentPhoto: req.file ? `/uploads/${req.file.filename}` : ''
    });

    req.session.flash = {
      type: 'success',
      message: `Badhai ho! "${course.title}" mein aapka enrollment confirm ho gaya.`
    };
    res.redirect(`/courses/view/${course._id}`);
  } catch (err) {
    if (req.file) deleteImageFile(`/uploads/${req.file.filename}`);
    const msg =
      err.code === 11000
        ? 'Is email se is course mein pehle hi enrollment ho chuka hai.'
        : 'Enrollment error: ' + err.message;
    req.session.flash = { type: 'danger', message: msg };
    res.redirect(`/courses/view/${req.params.courseId}`);
  }
});

// ADMIN: Remove an enrollment + photo file
router.post('/delete/:id', isAdmin, async (req, res) => {
  try {
    const deleted = await Enrollment.findByIdAndDelete(req.params.id);
    if (deleted && deleted.studentPhoto) {
      deleteImageFile(deleted.studentPhoto);
    }
    req.session.flash = { type: 'warning', message: 'Student enrollment remove kar diya gaya.' };
    res.redirect('/enrollments');
  } catch (err) {
    req.session.flash = { type: 'danger', message: 'Delete error: ' + err.message };
    res.redirect('/enrollments');
  }
});

module.exports = router;