const express = require('express');
const bcrypt = require('bcryptjs');
const PDFDocument = require('pdfkit');
const fs = require('fs');
const path = require('path');
const router = express.Router();

const Student = require('../models/Student');
const Course = require('../models/Course');
const Enrollment = require('../models/Enrollment');
const { isAdmin, isStudent } = require('../middleware/auth');
const { uploadStudentAvatar } = require('../middleware/upload');

function generateCode(prefix) {
  const year = new Date().getFullYear();
  const rand = Math.floor(100000 + Math.random() * 900000);
  return `${prefix}-${year}-${rand}`;
}

function getYoutubeEmbedUrl(url) {
  if (!url) return '';
  const match = url.match(/(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/);
  return match ? `https://www.youtube.com/embed/${match[1]}` : '';
}

async function findStudentEnrollment(courseId, studentSession) {
  if (!studentSession) return null;
  return Enrollment.findOne({
    course: courseId,
    $or: [{ student: studentSession.id }, { email: studentSession.email }]
  });
}

// 1. STUDENT AUTH (Login / Register / Logout)
router.get('/student/auth', (req, res) => {
  if (req.session.student) return res.redirect('/my-courses');
  const tab = req.query.tab === 'register' ? 'register' : 'login';
  res.render('student-auth', { tab });
});

router.post('/student/register', uploadStudentAvatar, async (req, res) => {
  try {
    const { name, email, phone, password } = req.body;
    const cleanEmail = email.trim().toLowerCase();

    const exists = await Student.findOne({ email: cleanEmail });
    if (exists) {
      req.session.flash = { type: 'danger', message: 'Is email se account pehle se bana hai. Login karein.' };
      return res.redirect('/student/auth?tab=login');
    }

    const hashedPassword = await bcrypt.hash(password, 10);
    const student = await Student.create({
      name: name.trim(),
      email: cleanEmail,
      phone: phone.trim(),
      password: hashedPassword,
      photo: req.file ? `/uploads/${req.file.filename}` : ''
    });

    await Enrollment.updateMany(
      { email: cleanEmail, student: null },
      { $set: { student: student._id } }
    );

    req.session.student = {
      id: student._id.toString(),
      name: student.name,
      email: student.email,
      phone: student.phone,
      photo: student.photo
    };
    req.session.flash = { type: 'success', message: `Welcome ${student.name}! Aapka student account ready hai.` };
    res.redirect('/my-courses');
  } catch (err) {
    req.session.flash = { type: 'danger', message: 'Signup error: ' + err.message };
    res.redirect('/student/auth?tab=register');
  }
});

router.post('/student/login', async (req, res) => {
  try {
    const { email, password } = req.body;
    const student = await Student.findOne({ email: email.trim().toLowerCase() });

    if (!student || !(await bcrypt.compare(password, student.password))) {
      req.session.flash = { type: 'danger', message: 'Galat email ya password!' };
      return res.redirect('/student/auth?tab=login');
    }

    req.session.student = {
      id: student._id.toString(),
      name: student.name,
      email: student.email,
      phone: student.phone,
      photo: student.photo
    };
    req.session.flash = { type: 'success', message: `Welcome back, ${student.name}!` };
    res.redirect('/my-courses');
  } catch (err) {
    req.session.flash = { type: 'danger', message: 'Login error: ' + err.message };
    res.redirect('/student/auth?tab=login');
  }
});

router.post('/student/logout', (req, res) => {
  delete req.session.student;
  req.session.flash = { type: 'info', message: 'Aap student account se logout ho gaye hain.' };
  res.redirect('/courses');
});

// 2. STUDENT "MY COURSES" DASHBOARD
router.get('/my-courses', isStudent, async (req, res) => {
  try {
    const enrollments = await Enrollment.find({
      $or: [{ student: req.session.student.id }, { email: req.session.student.email }]
    })
      .populate('course')
      .sort({ createdAt: -1 });

    const validEnrollments = enrollments.filter((e) => e.course);
    res.render('my-courses', { enrollments: validEnrollments });
  } catch (err) {
    req.session.flash = { type: 'danger', message: 'Error loading courses: ' + err.message };
    res.redirect('/courses');
  }
});

// 3. REAL-WORLD CHECKOUT & ENROLLMENT (Logged-in Student)
router.post('/checkout/:courseId', isStudent, async (req, res) => {
  try {
    const course = await Course.findById(req.params.courseId);
    if (!course) {
      req.session.flash = { type: 'danger', message: 'Course nahi mila.' };
      return res.redirect('/courses');
    }
    if ((course.status || 'Active') !== 'Active') {
      req.session.flash = { type: 'warning', message: 'Is course mein abhi admission band hai.' };
      return res.redirect(`/courses/view/${course._id}`);
    }

    const existing = await findStudentEnrollment(course._id, req.session.student);
    if (existing) {
      req.session.flash = { type: 'info', message: 'Aap is course mein pehle se enrolled hain!' };
      return res.redirect(`/classroom/${course._id}`);
    }

    const paymentMethod = ['UPI', 'Card', 'Cash at Institute'].includes(req.body.paymentMethod)
      ? req.body.paymentMethod
      : 'UPI';
    const paymentStatus = paymentMethod === 'Cash at Institute' ? 'Pending' : 'Paid';

    await Enrollment.create({
      course: course._id,
      student: req.session.student.id,
      studentName: req.session.student.name,
      email: req.session.student.email,
      phone: req.session.student.phone,
      studentPhoto: req.session.student.photo || '',
      amountPaid: course.fees || 0,
      paymentMethod,
      paymentStatus,
      receiptNo: generateCode('INV')
    });

    req.session.flash = {
      type: 'success',
      message: `Admission confirmed! "${course.title}" ab aapke Classroom mein unlock ho gaya hai.`
    };
    res.redirect(`/classroom/${course._id}`);
  } catch (err) {
    req.session.flash = { type: 'danger', message: 'Checkout error: ' + err.message };
    res.redirect(`/courses/view/${req.params.courseId}`);
  }
});

// 4. CLASSROOM VIDEO PLAYER & CURRICULUM
router.get('/classroom/:courseId', async (req, res) => {
  try {
    const course = await Course.findById(req.params.courseId);
    if (!course) {
      req.session.flash = { type: 'danger', message: 'Course nahi mila.' };
      return res.redirect('/courses');
    }

    const isAdminUser = Boolean(req.session.admin);
    const enrollment = await findStudentEnrollment(course._id, req.session.student);

    if (!isAdminUser && !enrollment) {
      req.session.flash = {
        type: 'warning',
        message: 'Classroom access karne ke liye pehle is course mein enroll karein.'
      };
      return res.redirect(`/courses/view/${course._id}`);
    }

    const lessons = course.lessons || [];
    const requestedIndex = parseInt(req.query.lesson, 10);
    const activeIndex =
      !isNaN(requestedIndex) && requestedIndex >= 0 && requestedIndex < lessons.length
        ? requestedIndex
        : 0;
    const activeLesson = lessons[activeIndex] || null;
    const embedUrl = activeLesson ? getYoutubeEmbedUrl(activeLesson.videoUrl) : '';

    const completedSet = new Set(enrollment ? enrollment.completedLessons || [] : []);
    const completedCount = lessons.filter((l) => completedSet.has(l._id.toString())).length;
    const progress = lessons.length > 0 ? Math.round((completedCount / lessons.length) * 100) : 0;

    res.render('classroom', {
      course,
      enrollment,
      lessons,
      activeLesson,
      activeIndex,
      embedUrl,
      progress,
      completedSet
    });
  } catch (err) {
    req.session.flash = { type: 'danger', message: 'Classroom error: ' + err.message };
    res.redirect('/courses');
  }
});

// ADMIN: Add Lesson to Course
router.post('/classroom/:courseId/lessons', isAdmin, async (req, res) => {
  try {
    const course = await Course.findById(req.params.courseId);
    if (!course) return res.redirect('/courses');

    course.lessons.push({
      title: req.body.title,
      videoUrl: req.body.videoUrl,
      duration: req.body.duration || '15 min',
      notes: req.body.notes || ''
    });
    await course.save();

    req.session.flash = { type: 'success', message: 'Naya video lesson add ho gaya!' };
    res.redirect(`/classroom/${course._id}?lesson=${course.lessons.length - 1}`);
  } catch (err) {
    req.session.flash = { type: 'danger', message: 'Lesson add error: ' + err.message };
    res.redirect(`/classroom/${req.params.courseId}`);
  }
});

// ADMIN: Delete Lesson from Course
router.post('/classroom/:courseId/lessons/:lessonId/delete', isAdmin, async (req, res) => {
  try {
    const course = await Course.findById(req.params.courseId);
    if (course) {
      course.lessons.pull(req.params.lessonId);
      await course.save();
    }
    req.session.flash = { type: 'warning', message: 'Lesson delete kar diya gaya.' };
    res.redirect(`/classroom/${req.params.courseId}`);
  } catch (err) {
    req.session.flash = { type: 'danger', message: 'Delete error: ' + err.message };
    res.redirect(`/classroom/${req.params.courseId}`);
  }
});

// STUDENT: Toggle Lesson Complete + Auto-Unlock Certificate at 100%
router.post('/classroom/:courseId/lessons/:lessonId/toggle', isStudent, async (req, res) => {
  try {
    const course = await Course.findById(req.params.courseId);
    const enrollment = await findStudentEnrollment(req.params.courseId, req.session.student);
    if (!course || !enrollment) return res.redirect('/my-courses');

    const lid = req.params.lessonId;
    const list = enrollment.completedLessons || [];
    const idx = list.indexOf(lid);

    if (idx === -1) {
      list.push(lid);
    } else {
      list.splice(idx, 1);
    }
    enrollment.completedLessons = list;

    const totalLessons = (course.lessons || []).length;
    const doneCount = (course.lessons || []).filter((l) => list.includes(l._id.toString())).length;

    if (totalLessons > 0 && doneCount === totalLessons && !enrollment.certificateId) {
      enrollment.certificateId = generateCode('CERT');
      enrollment.completedAt = new Date();
      req.session.flash = {
        type: 'success',
        message: 'Badhai ho! Course 100% complete ho gaya — aapka Official PDF Certificate unlock ho gaya hai!'
      };
    }

    await enrollment.save();
    const nextIdx = req.body.currentIndex || 0;
    res.redirect(`/classroom/${course._id}?lesson=${nextIdx}`);
  } catch (err) {
    req.session.flash = { type: 'danger', message: 'Progress update error: ' + err.message };
    res.redirect(`/classroom/${req.params.courseId}`);
  }
});

// 5. AUTOMATIC PDF FEE RECEIPT DOWNLOAD
router.get('/receipt/:enrollmentId', async (req, res) => {
  try {
    const enrollment = await Enrollment.findById(req.params.enrollmentId).populate('course');
    if (!enrollment || !enrollment.course) return res.status(404).send('Receipt not found');

    const isOwner =
      req.session.student &&
      (enrollment.email === req.session.student.email ||
        (enrollment.student && enrollment.student.toString() === req.session.student.id));

    if (!req.session.admin && !isOwner) {
      return res.status(403).send('Access denied. Login karke try karein.');
    }

    if (!enrollment.receiptNo) {
      enrollment.receiptNo = generateCode('INV');
      await enrollment.save();
    }

    const doc = new PDFDocument({ size: 'A4', margin: 50 });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="Receipt-${enrollment.receiptNo}.pdf"`);
    doc.pipe(res);

    // Header Banner
    doc.rect(0, 0, doc.page.width, 110).fill('#0f172a');
    doc.fillColor('#ffffff').fontSize(24).font('Helvetica-Bold').text('COURSE MANAGER ACADEMY', 50, 35);
    doc.fontSize(11).font('Helvetica').fillColor('#cbd5e1').text('Official Admission & Fee Receipt', 50, 68);
    doc.fillColor('#38bdf8').fontSize(12).text(`Receipt No: ${enrollment.receiptNo}`, 350, 42, { align: 'right', width: 195 });
    doc.fillColor('#cbd5e1').fontSize(10).text(`Date: ${new Date(enrollment.createdAt).toLocaleDateString('en-IN')}`, 350, 62, { align: 'right', width: 195 });

    // Student Photo (if JPG/PNG exists)
    if (enrollment.studentPhoto) {
      const photoPath = path.join(__dirname, '..', 'public', enrollment.studentPhoto);
      if (fs.existsSync(photoPath)) {
        try {
          doc.image(photoPath, 465, 130, { width: 75, height: 75, fit: [75, 75] });
        } catch (e) {}
      }
    }

    // Student Details
    doc.fillColor('#0f172a').fontSize(14).font('Helvetica-Bold').text('Student Information', 50, 135);
    doc.moveTo(50, 155).lineTo(440, 155).strokeColor('#e2e8f0').stroke();
    doc.fontSize(11).font('Helvetica').fillColor('#334155');
    doc.text(`Student Name:  ${enrollment.studentName}`, 50, 168);
    doc.text(`Email Address:  ${enrollment.email}`, 50, 188);
    doc.text(`Phone Number: ${enrollment.phone}`, 50, 208);

    // Course & Fee Table
    doc.fillColor('#0f172a').fontSize(14).font('Helvetica-Bold').text('Course & Payment Summary', 50, 255);
    doc.rect(50, 280, 495, 28).fill('#f1f5f9');
    doc.fillColor('#0f172a').fontSize(10).font('Helvetica-Bold');
    doc.text('Course Code', 60, 290);
    doc.text('Course Title', 150, 290);
    doc.text('Duration', 355, 290);
    doc.text('Amount (INR)', 440, 290, { width: 95, align: 'right' });

    const amount = enrollment.amountPaid || enrollment.course.fees || 0;
    doc.font('Helvetica').fillColor('#334155').fontSize(11);
    doc.text(enrollment.course.code, 60, 322);
    doc.text(enrollment.course.title, 150, 322, { width: 195 });
    doc.text(enrollment.course.duration || '3 Months', 355, 322);
    doc.font('Helvetica-Bold').text(`Rs. ${amount.toLocaleString('en-IN')}`, 440, 322, { width: 95, align: 'right' });

    doc.moveTo(50, 360).lineTo(545, 360).strokeColor('#cbd5e1').stroke();

    // Payment Status Box
    const isPaid = (enrollment.paymentStatus || 'Paid') === 'Paid';
    doc.rect(50, 380, 495, 65).fill(isPaid ? '#ecfdf5' : '#fffbeb');
    doc.fillColor(isPaid ? '#065f46' : '#92400e').fontSize(13).font('Helvetica-Bold');
    doc.text(`Payment Status: ${enrollment.paymentStatus || 'Paid'}`, 70, 396);
    doc.fontSize(10).font('Helvetica').text(`Payment Method: ${enrollment.paymentMethod || 'UPI'}  |  Instructor: ${enrollment.course.instructor}`, 70, 418);

    doc.fillColor('#64748b').fontSize(9).text('This is a computer-generated admission receipt and does not require a physical signature.', 50, 760, { align: 'center', width: 495 });
    doc.end();
  } catch (err) {
    res.status(500).send('PDF generation error: ' + err.message);
  }
});

// 6. OFFICIAL COURSE COMPLETION CERTIFICATE PDF
router.get('/certificate/:enrollmentId', async (req, res) => {
  try {
    const enrollment = await Enrollment.findById(req.params.enrollmentId).populate('course');
    if (!enrollment || !enrollment.course) return res.status(404).send('Record not found');

    const isOwner =
      req.session.student &&
      (enrollment.email === req.session.student.email ||
        (enrollment.student && enrollment.student.toString() === req.session.student.id));

    if (!req.session.admin && !isOwner) {
      return res.status(403).send('Access denied.');
    }

    if (!enrollment.certificateId) {
      if (req.session.admin) {
        enrollment.certificateId = generateCode('CERT');
        enrollment.completedAt = new Date();
        await enrollment.save();
      } else {
        req.session.flash = { type: 'warning', message: 'Certificate unlock karne ke liye saare lessons complete karein.' };
        return res.redirect(`/classroom/${enrollment.course._id}`);
      }
    }

    const doc = new PDFDocument({ size: 'A4', layout: 'landscape', margin: 40 });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="Certificate-${enrollment.certificateId}.pdf"`);
    doc.pipe(res);

    const w = doc.page.width;
    const h = doc.page.height;

    // Gold & Navy Double Border
    doc.rect(20, 20, w - 40, h - 40).lineWidth(6).strokeColor('#0f172a').stroke();
    doc.rect(32, 32, w - 64, h - 64).lineWidth(2).strokeColor('#d97706').stroke();

    doc.fillColor('#d97706').fontSize(14).font('Helvetica-Bold').text('COURSE MANAGER ACADEMY', 0, 75, { align: 'center', width: w });
    doc.fillColor('#0f172a').fontSize(38).font('Helvetica-Bold').text('CERTIFICATE OF COMPLETION', 0, 108, { align: 'center', width: w });
    doc.fillColor('#475569').fontSize(15).font('Helvetica').text('This is proudly presented to', 0, 175, { align: 'center', width: w });

    doc.fillColor('#1d4ed8').fontSize(32).font('Helvetica-Bold').text(enrollment.studentName.toUpperCase(), 0, 210, { align: 'center', width: w });
    doc.moveTo(220, 255).lineTo(w - 220, 255).lineWidth(1.5).strokeColor('#d97706').stroke();

    doc.fillColor('#334155').fontSize(15).font('Helvetica').text('for successfully completing the professional course', 0, 278, { align: 'center', width: w });
    doc.fillColor('#0f172a').fontSize(24).font('Helvetica-Bold').text(`${enrollment.course.title} (${enrollment.course.code})`, 0, 310, { align: 'center', width: w });
    doc.fillColor('#64748b').fontSize(12).font('Helvetica').text(`Category: ${enrollment.course.category || 'Technology'}  |  Duration: ${enrollment.course.duration || '3 Months'}  |  Credits: ${enrollment.course.credits}`, 0, 350, { align: 'center', width: w });

    const issueDate = new Date(enrollment.completedAt || new Date()).toLocaleDateString('en-IN', {
      day: 'numeric',
      month: 'long',
      year: 'numeric'
    });

    // Footer Signatures & Verify ID
    doc.fillColor('#0f172a').fontSize(12).font('Helvetica-Bold').text(enrollment.course.instructor, 90, 455);
    doc.moveTo(90, 475).lineTo(240, 475).lineWidth(1).strokeColor('#94a3b8').stroke();
    doc.fillColor('#64748b').fontSize(10).font('Helvetica').text('Lead Instructor', 90, 482);

    doc.fillColor('#0f172a').fontSize(11).font('Helvetica-Bold').text(`Certificate ID: ${enrollment.certificateId}`, 0, 460, { align: 'center', width: w });
    doc.fillColor('#64748b').fontSize(10).font('Helvetica').text(`Issued on: ${issueDate}  |  Verify at /verify`, 0, 480, { align: 'center', width: w });

    doc.fillColor('#0f172a').fontSize(12).font('Helvetica-Bold').text('Academic Director', w - 240, 455, { width: 150, align: 'right' });
    doc.moveTo(w - 240, 475).lineTo(w - 90, 475).lineWidth(1).strokeColor('#94a3b8').stroke();
    doc.fillColor('#64748b').fontSize(10).font('Helvetica').text('Course Manager Academy', w - 240, 482, { width: 150, align: 'right' });

    doc.end();
  } catch (err) {
    res.status(500).send('Certificate error: ' + err.message);
  }
});

// 7. PUBLIC CERTIFICATE VERIFICATION PAGE
router.get('/verify', async (req, res) => {
  try {
    const certId = (req.query.id || '').trim().toUpperCase();
    let record = null;
    if (certId) {
      record = await Enrollment.findOne({ certificateId: certId }).populate('course');
    }
    res.render('verify', { certId, record });
  } catch (err) {
    res.render('verify', { certId: '', record: null });
  }
});

// 8. ADMIN ANALYTICS & REVENUE DASHBOARD
router.get('/analytics', isAdmin, async (req, res) => {
  try {
    const [courses, enrollments, totalStudents] = await Promise.all([
      Course.find(),
      Enrollment.find().populate('course', 'code title fees category').sort({ createdAt: -1 }),
      Student.countDocuments()
    ]);

    let totalRevenue = 0;
    let pendingRevenue = 0;
    const courseEnrollMap = {};

    enrollments.forEach((e) => {
      const fee = e.amountPaid || (e.course ? e.course.fees : 0) || 0;
      if ((e.paymentStatus || 'Paid') === 'Paid') totalRevenue += fee;
      else pendingRevenue += fee;

      if (e.course) {
        courseEnrollMap[e.course.title] = (courseEnrollMap[e.course.title] || 0) + 1;
      }
    });

    const catMap = {};
    courses.forEach((c) => {
      const cat = c.category || 'Other';
      catMap[cat] = (catMap[cat] || 0) + 1;
    });

    res.render('analytics', {
      summary: {
        totalRevenue,
        pendingRevenue,
        totalStudents,
        totalCourses: courses.length,
        totalEnrollments: enrollments.length,
        certificatesIssued: enrollments.filter((e) => e.certificateId).length
      },
      recentEnrollments: enrollments.slice(0, 15),
      chartPayload: {
        categoryLabels: Object.keys(catMap),
        categoryCounts: Object.values(catMap),
        courseLabels: Object.keys(courseEnrollMap),
        courseCounts: Object.values(courseEnrollMap)
      }
    });
  } catch (err) {
    req.session.flash = { type: 'danger', message: 'Analytics error: ' + err.message };
    res.redirect('/courses');
  }
});

// ADMIN: Toggle Payment Status (Paid / Pending)
router.post('/analytics/toggle-payment/:id', isAdmin, async (req, res) => {
  try {
    const item = await Enrollment.findById(req.params.id);
    if (item) {
      item.paymentStatus = item.paymentStatus === 'Paid' ? 'Pending' : 'Paid';
      await item.save();
      req.session.flash = { type: 'success', message: `Payment status updated to ${item.paymentStatus}.` };
    }
    res.redirect('/analytics');
  } catch (err) {
    req.session.flash = { type: 'danger', message: 'Update error: ' + err.message };
    res.redirect('/analytics');
  }
});

module.exports = router;
