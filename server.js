require('dotenv').config();
const express = require('express');
const mongoose = require('mongoose');
const session = require('express-session');
const bcrypt = require('bcryptjs');
const path = require('path');

const Admin = require('./models/Admin');
const { Coupon } = require('./models/ProModels');
const authRoutes = require('./routes/authRoutes');
const courseRoutes = require('./routes/courseRoutes');
const enrollmentRoutes = require('./routes/enrollmentRoutes');
const lmsRoutes = require('./routes/lmsRoutes');
const proRoutes = require('./routes/proRoutes');

const app = express();
const PORT = process.env.PORT || 3000;
const MONGO_URI = process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/course_management';
const SESSION_SECRET = process.env.SESSION_SECRET || 'course-manager-secret-key-2026';

app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));
app.use(express.urlencoded({ extended: true }));
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

app.use(
  session({
    secret: SESSION_SECRET,
    resave: false,
    saveUninitialized: false
  })
);

app.use((req, res, next) => {
  res.locals.admin = req.session.admin || null;
  res.locals.student = req.session.student || null;
  res.locals.flash = req.session.flash || null;
  delete req.session.flash;
  next();
});

async function seedDefaults() {
  const adminCount = await Admin.countDocuments();
  if (adminCount === 0) {
    const username = process.env.ADMIN_USERNAME || 'admin';
    const password = process.env.ADMIN_PASSWORD || 'admin123';
    const hashedPassword = await bcrypt.hash(password, 10);
    await Admin.create({ username, password: hashedPassword });
    console.log(`Default Admin created -> Username: ${username} | Password: ${password}`);
  }

  const couponCount = await Coupon.countDocuments();
  if (couponCount === 0) {
    await Coupon.create({ code: 'WELCOME20', discountType: 'percent', discountValue: 20, isActive: true });
    console.log('Default Coupon created -> WELCOME20 (20% OFF)');
  }
}

mongoose
  .connect(MONGO_URI)
  .then(async () => {
    console.log('Connected to MongoDB');
    await seedDefaults();
  })
  .catch((err) => console.error('MongoDB connection error:', err));

app.get('/', (req, res) => res.redirect('/courses'));
app.use('/', authRoutes);
app.use('/', lmsRoutes);
app.use('/', proRoutes);
app.use('/courses', courseRoutes);
app.use('/enrollments', enrollmentRoutes);

app.listen(PORT, () => {
  console.log(`Server running at http://localhost:${PORT}`);
});