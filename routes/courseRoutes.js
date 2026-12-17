const express = require('express');
const fs = require('fs');
const path = require('path');
const router = express.Router();

const Course = require('../models/Course');
const Enrollment = require('../models/Enrollment');
const { isAdmin } = require('../middleware/auth');
const { uploadThumbnail } = require('../middleware/upload');

const CATEGORIES = [
  'Web Development',
  'Data Science & AI',
  'Mobile Apps',
  'Design',
  'Database',
  'Other'
];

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

// EXPORT CSV (Admin Only)
router.get('/export', isAdmin, async (req, res) => {
  try {
    const [courses, enrollCounts] = await Promise.all([
      Course.find().sort({ createdAt: -1 }),
      Enrollment.aggregate([{ $group: { _id: '$course', count: { $sum: 1 } } }])
    ]);

    const countMap = {};
    enrollCounts.forEach((e) => {
      countMap[e._id.toString()] = e.count;
    });

    const headers = [
      'Code',
      'Title',
      'Category',
      'Instructor',
      'Duration',
      'Fees (INR)',
      'Credits',
      'Status',
      'Enrolled Students',
      'Created Date'
    ];

    const rows = courses.map((c) => [
      c.code,
      c.title,
      c.category || 'Web Development',
      c.instructor,
      c.duration || '3 Months',
      c.fees || 0,
      c.credits,
      c.status || 'Active',
      countMap[c._id.toString()] || 0,
      new Date(c.createdAt).toLocaleDateString('en-IN')
    ]);

    const csvContent =
      '\uFEFF' + [headers, ...rows].map((row) => row.map(escapeCsv).join(',')).join('\r\n');

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="courses.csv"');
    res.send(csvContent);
  } catch (err) {
    req.session.flash = { type: 'danger', message: 'CSV export failed: ' + err.message };
    res.redirect('/courses');
  }
});

// READ: Dashboard + Search + Filter + Sort + Pagination
router.get('/', async (req, res) => {
  try {
    const {
      search = '',
      category = '',
      status = '',
      sort = 'newest',
      page = '1'
    } = req.query;

    const filter = {};
    if (search.trim()) {
      const safeText = search.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const regex = new RegExp(safeText, 'i');
      filter.$or = [{ title: regex }, { code: regex }, { instructor: regex }];
    }
    if (category) filter.category = category;
    if (status) filter.status = status;

    const sortOptions = {
      newest: { createdAt: -1 },
      oldest: { createdAt: 1 },
      fees_asc: { fees: 1 },
      fees_desc: { fees: -1 },
      title_asc: { title: 1 }
    };
    const sortBy = sortOptions[sort] || sortOptions.newest;

    const perPage = 6;
    const totalFiltered = await Course.countDocuments(filter);
    const totalPages = Math.max(1, Math.ceil(totalFiltered / perPage));
    const currentPage = Math.min(Math.max(1, parseInt(page, 10) || 1), totalPages);

    const [courses, allCourses, enrollCounts, totalEnrollments] = await Promise.all([
      Course.find(filter)
        .sort(sortBy)
        .skip((currentPage - 1) * perPage)
        .limit(perPage),
      Course.find(),
      Enrollment.aggregate([{ $group: { _id: '$course', count: { $sum: 1 } } }]),
      Enrollment.countDocuments()
    ]);

    const countMap = {};
    enrollCounts.forEach((e) => {
      countMap[e._id.toString()] = e.count;
    });

    const stats = {
      total: allCourses.length,
      active: allCourses.filter((c) => (c.status || 'Active') === 'Active').length,
      totalCredits: allCourses.reduce((sum, c) => sum + (c.credits || 0), 0),
      totalEnrollments
    };

    const buildPageUrl = (pageNum) => {
      const params = new URLSearchParams();
      if (search) params.set('search', search);
      if (category) params.set('category', category);
      if (status) params.set('status', status);
      if (sort && sort !== 'newest') params.set('sort', sort);
      params.set('page', pageNum);
      return `/courses?${params.toString()}`;
    };

    res.render('index', {
      courses,
      stats,
      countMap,
      categories: CATEGORIES,
      query: { search, category, status, sort },
      pagination: { currentPage, totalPages, totalFiltered },
      buildPageUrl
    });
  } catch (err) {
    res.status(500).send('Error loading courses: ' + err.message);
  }
});

// VIEW: Course details + Enrolled count
router.get('/view/:id', async (req, res) => {
  try {
    const course = await Course.findById(req.params.id);
    if (!course) {
      req.session.flash = { type: 'danger', message: 'Course nahi mila.' };
      return res.redirect('/courses');
    }
    const enrolledCount = await Enrollment.countDocuments({ course: course._id });
    res.render('view', { course, enrolledCount });
  } catch (err) {
    req.session.flash = { type: 'danger', message: 'Invalid course ID.' };
    res.redirect('/courses');
  }
});

// CREATE (Form - Admin Only)
router.get('/new', isAdmin, (req, res) => {
  res.render('create', { categories: CATEGORIES, formData: {} });
});

// CREATE (Action - Admin Only + Image Upload)
router.post('/', isAdmin, uploadThumbnail, async (req, res) => {
  try {
    const data = { ...req.body };
    if (req.file) {
      data.thumbnail = `/uploads/${req.file.filename}`;
    }
    await Course.create(data);
    req.session.flash = { type: 'success', message: 'Naya course successfully add ho gaya!' };
    res.redirect('/courses');
  } catch (err) {
    if (req.file) deleteImageFile(`/uploads/${req.file.filename}`);
    const msg =
      err.code === 11000
        ? `Course code "${req.body.code}" pehle se exist karta hai.`
        : 'Error creating course: ' + err.message;
    res.locals.flash = { type: 'danger', message: msg };
    res.status(400).render('create', { categories: CATEGORIES, formData: req.body });
  }
});

// UPDATE (Form - Admin Only)
router.get('/edit/:id', isAdmin, async (req, res) => {
  try {
    const course = await Course.findById(req.params.id);
    if (!course) {
      req.session.flash = { type: 'danger', message: 'Course nahi mila.' };
      return res.redirect('/courses');
    }
    res.render('edit', { course, categories: CATEGORIES });
  } catch (err) {
    req.session.flash = { type: 'danger', message: 'Error loading course.' };
    res.redirect('/courses');
  }
});

// UPDATE (Action - Admin Only + Optional New Image)
router.post('/edit/:id', isAdmin, uploadThumbnail, async (req, res) => {
  try {
    const existing = await Course.findById(req.params.id);
    if (!existing) {
      if (req.file) deleteImageFile(`/uploads/${req.file.filename}`);
      req.session.flash = { type: 'danger', message: 'Course nahi mila.' };
      return res.redirect('/courses');
    }

    const data = { ...req.body };
    if (req.file) {
      data.thumbnail = `/uploads/${req.file.filename}`;
    }

    await Course.findByIdAndUpdate(req.params.id, data, { runValidators: true });
    if (req.file && existing.thumbnail) {
      deleteImageFile(existing.thumbnail);
    }

    req.session.flash = { type: 'success', message: 'Course successfully update ho gaya!' };
    res.redirect('/courses');
  } catch (err) {
    if (req.file) deleteImageFile(`/uploads/${req.file.filename}`);
    const msg =
      err.code === 11000
        ? `Course code "${req.body.code}" kisi aur course mein use ho raha hai.`
        : 'Error updating course: ' + err.message;
    req.session.flash = { type: 'danger', message: msg };
    res.redirect(`/courses/edit/${req.params.id}`);
  }
});

// DELETE (Admin Only + Cleanup enrollments & images)
router.post('/delete/:id', isAdmin, async (req, res) => {
  try {
    const deleted = await Course.findByIdAndDelete(req.params.id);
    if (deleted) {
      const enrollments = await Enrollment.find({ course: deleted._id });
      enrollments.forEach((e) => deleteImageFile(e.studentPhoto));
      await Enrollment.deleteMany({ course: deleted._id });
      deleteImageFile(deleted.thumbnail);
    }
    req.session.flash = { type: 'warning', message: 'Course aur uske enrollments delete kar diye gaye.' };
    res.redirect('/courses');
  } catch (err) {
    req.session.flash = { type: 'danger', message: 'Delete error: ' + err.message };
    res.redirect('/courses');
  }
});

module.exports = router;
