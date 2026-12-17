const express = require('express');
const router = express.Router();

const Student = require('../models/Student');
const Course = require('../models/Course');
const Enrollment = require('../models/Enrollment');
const { Coupon, Review, Doubt } = require('../models/ProModels');
const { isAdmin, isStudent } = require('../middleware/auth');

function generateCode(prefix) {
  const year = new Date().getFullYear();
  const rand = Math.floor(100000 + Math.random() * 900000);
  return `${prefix}-${year}-${rand}`;
}

function calcDiscount(originalFee, coupon) {
  if (!coupon || !coupon.isActive || originalFee <= 0) return 0;
  if (coupon.discountType === 'percent') {
    return Math.min(originalFee, Math.round((originalFee * coupon.discountValue) / 100));
  }
  return Math.min(originalFee, Math.round(coupon.discountValue));
}

// 1. ADMIN: ALL REGISTERED STUDENTS DIRECTORY
router.get('/students', isAdmin, async (req, res) => {
  try {
    const search = (req.query.search || '').trim();
    const filter = {};
    if (search) {
      const safe = search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const regex = new RegExp(safe, 'i');
      filter.$or = [{ name: regex }, { email: regex }, { phone: regex }];
    }

    const [students, enrollments] = await Promise.all([
      Student.find(filter).select('-password').sort({ createdAt: -1 }),
      Enrollment.find().populate('course', 'title code')
    ]);

    const studentMap = {};
    enrollments.forEach((e) => {
      const key = (e.email || '').toLowerCase();
      if (!studentMap[key]) studentMap[key] = [];
      if (e.course) studentMap[key].push(e.course.title);
    });

    res.render('students', { students, studentMap, search });
  } catch (err) {
    req.session.flash = { type: 'danger', message: 'Students load error: ' + err.message };
    res.redirect('/courses');
  }
});

router.post('/students/delete/:id', isAdmin, async (req, res) => {
  try {
    await Student.findByIdAndDelete(req.params.id);
    req.session.flash = { type: 'warning', message: 'Student account delete kar diya gaya.' };
    res.redirect('/students');
  } catch (err) {
    req.session.flash = { type: 'danger', message: 'Delete error: ' + err.message };
    res.redirect('/students');
  }
});

// 2. ADMIN: COUPON MANAGEMENT
router.get('/coupons', isAdmin, async (req, res) => {
  try {
    const coupons = await Coupon.find().sort({ createdAt: -1 });
    res.render('coupons', { coupons });
  } catch (err) {
    req.session.flash = { type: 'danger', message: 'Coupons load error: ' + err.message };
    res.redirect('/courses');
  }
});

router.post('/coupons', isAdmin, async (req, res) => {
  try {
    const { code, discountType, discountValue } = req.body;
    await Coupon.create({
      code: code.trim().toUpperCase(),
      discountType,
      discountValue: Number(discountValue)
    });
    req.session.flash = { type: 'success', message: `Coupon "${code.toUpperCase()}" create ho gaya!` };
    res.redirect('/coupons');
  } catch (err) {
    const msg = err.code === 11000 ? 'Yeh coupon code pehle se exist karta hai.' : err.message;
    req.session.flash = { type: 'danger', message: msg };
    res.redirect('/coupons');
  }
});

router.post('/coupons/toggle/:id', isAdmin, async (req, res) => {
  try {
    const c = await Coupon.findById(req.params.id);
    if (c) {
      c.isActive = !c.isActive;
      await c.save();
    }
    res.redirect('/coupons');
  } catch (err) {
    res.redirect('/coupons');
  }
});

router.post('/coupons/delete/:id', isAdmin, async (req, res) => {
  try {
    await Coupon.findByIdAndDelete(req.params.id);
    req.session.flash = { type: 'warning', message: 'Coupon delete kar diya gaya.' };
    res.redirect('/coupons');
  } catch (err) {
    res.redirect('/coupons');
  }
});

// 3. LIVE COUPON VALIDATION API + PRO CHECKOUT
router.get('/api/apply-coupon', async (req, res) => {
  try {
    const code = (req.query.code || '').trim().toUpperCase();
    const course = await Course.findById(req.query.courseId);
    if (!course) return res.json({ valid: false, message: 'Course nahi mila.' });

    const coupon = await Coupon.findOne({ code, isActive: true });
    if (!coupon) return res.json({ valid: false, message: 'Invalid ya expired coupon code.' });

    const originalFee = course.fees || 0;
    const discount = calcDiscount(originalFee, coupon);
    const finalFee = Math.max(0, originalFee - discount);

    res.json({
      valid: true,
      code: coupon.code,
      originalFee,
      discount,
      finalFee,
      message: `Coupon "${coupon.code}" applied! Aapne ₹${discount.toLocaleString('en-IN')} bachaye.`
    });
  } catch (err) {
    res.json({ valid: false, message: 'Coupon verify nahi ho paya.' });
  }
});

router.post('/pro-checkout/:courseId', isStudent, async (req, res) => {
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

    const existing = await Enrollment.findOne({
      course: course._id,
      $or: [{ student: req.session.student.id }, { email: req.session.student.email }]
    });
    if (existing) {
      req.session.flash = { type: 'info', message: 'Aap is course mein pehle se enrolled hain!' };
      return res.redirect(`/classroom/${course._id}`);
    }

    let originalFee = course.fees || 0;
    let discount = 0;
    const rawCode = (req.body.couponCode || '').trim().toUpperCase();
    if (rawCode) {
      const coupon = await Coupon.findOne({ code: rawCode, isActive: true });
      if (coupon) {
        discount = calcDiscount(originalFee, coupon);
        coupon.usedCount += 1;
        await coupon.save();
      }
    }

    const finalFee = Math.max(0, originalFee - discount);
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
      amountPaid: finalFee,
      paymentMethod,
      paymentStatus,
      receiptNo: generateCode('INV')
    });

    const discountMsg = discount > 0 ? ` (₹${discount} coupon discount applied!)` : '';
    req.session.flash = {
      type: 'success',
      message: `Admission confirmed! "${course.title}" unlock ho gaya.${discountMsg}`
    };
    res.redirect(`/classroom/${course._id}`);
  } catch (err) {
    req.session.flash = { type: 'danger', message: 'Checkout error: ' + err.message };
    res.redirect(`/courses/view/${req.params.courseId}`);
  }
});

// 4. COURSE RATINGS & REVIEWS API + SUBMIT
router.get('/api/ratings-summary', async (req, res) => {
  try {
    const agg = await Review.aggregate([
      { $group: { _id: '$course', avg: { $avg: '$rating' }, count: { $sum: 1 } } }
    ]);
    const summary = {};
    agg.forEach((item) => {
      summary[item._id.toString()] = {
        avg: Number(item.avg.toFixed(1)),
        count: item.count
      };
    });
    res.json(summary);
  } catch (err) {
    res.json({});
  }
});

router.get('/api/reviews/:courseId', async (req, res) => {
  try {
    const reviews = await Review.find({ course: req.params.courseId }).sort({ createdAt: -1 });
    const count = reviews.length;
    const avg = count > 0 ? Number((reviews.reduce((s, r) => s + r.rating, 0) / count).toFixed(1)) : 0;
    res.json({ avg, count, reviews });
  } catch (err) {
    res.json({ avg: 0, count: 0, reviews: [] });
  }
});

router.post('/reviews/:courseId', isStudent, async (req, res) => {
  try {
    const enrolled = await Enrollment.findOne({
      course: req.params.courseId,
      $or: [{ student: req.session.student.id }, { email: req.session.student.email }]
    });

    if (!enrolled) {
      req.session.flash = { type: 'warning', message: 'Review dene ke liye pehle is course mein enroll karein.' };
      return res.redirect(`/courses/view/${req.params.courseId}`);
    }

    const rating = Math.min(5, Math.max(1, parseInt(req.body.rating, 10) || 5));
    await Review.findOneAndUpdate(
      { course: req.params.courseId, student: req.session.student.id },
      {
        course: req.params.courseId,
        student: req.session.student.id,
        studentName: req.session.student.name,
        studentPhoto: req.session.student.photo || '',
        rating,
        comment: req.body.comment.trim()
      },
      { upsert: true, new: true, runValidators: true }
    );

    req.session.flash = { type: 'success', message: 'Aapka review save ho gaya! Thank you.' };
    res.redirect(`/courses/view/${req.params.courseId}`);
  } catch (err) {
    req.session.flash = { type: 'danger', message: 'Review error: ' + err.message };
    res.redirect(`/courses/view/${req.params.courseId}`);
  }
});

// 5. CLASSROOM LIVE DOUBTS / Q&A
router.get('/api/doubts/:courseId', async (req, res) => {
  try {
    const doubts = await Doubt.find({ course: req.params.courseId }).sort({ createdAt: -1 });
    res.json({ doubts });
  } catch (err) {
    res.json({ doubts: [] });
  }
});

router.post('/doubts/:courseId', async (req, res) => {
  try {
    if (!req.session.student && !req.session.admin) {
      req.session.flash = { type: 'warning', message: 'Doubt poochne ke liye login karein.' };
      return res.redirect('/student/auth?tab=login');
    }

    const authorName = req.session.student
      ? req.session.student.name
      : `${req.session.admin.username} (Instructor)`;
    const authorPhoto = req.session.student ? req.session.student.photo || '' : '';

    await Doubt.create({
      course: req.params.courseId,
      studentName: authorName,
      studentPhoto: authorPhoto,
      question: req.body.question.trim()
    });

    req.session.flash = { type: 'success', message: 'Aapka doubt post ho gaya!' };
    res.redirect(req.get('Referrer') || `/classroom/${req.params.courseId}`);
  } catch (err) {
    req.session.flash = { type: 'danger', message: 'Doubt post error: ' + err.message };
    res.redirect(req.get('Referrer') || `/classroom/${req.params.courseId}`);
  }
});

router.post('/doubts/:doubtId/reply', isAdmin, async (req, res) => {
  try {
    await Doubt.findByIdAndUpdate(req.params.doubtId, {
      reply: req.body.reply.trim(),
      repliedBy: req.session.admin.username || 'Admin',
      repliedAt: new Date()
    });
    req.session.flash = { type: 'success', message: 'Doubt ka reply save ho gaya!' };
    res.redirect(req.get('Referrer') || '/courses');
  } catch (err) {
    res.redirect(req.get('Referrer') || '/courses');
  }
});

router.post('/doubts/:doubtId/delete', isAdmin, async (req, res) => {
  try {
    await Doubt.findByIdAndDelete(req.params.doubtId);
    req.session.flash = { type: 'warning', message: 'Doubt delete kar diya gaya.' };
    res.redirect(req.get('Referrer') || '/courses');
  } catch (err) {
    res.redirect(req.get('Referrer') || '/courses');
  }
});

module.exports = router;