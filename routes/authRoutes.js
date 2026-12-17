const express = require('express');
const bcrypt = require('bcryptjs');
const router = express.Router();
const Admin = require('../models/Admin');

router.get('/login', (req, res) => {
  if (req.session.admin) return res.redirect('/courses');
  res.render('login');
});

router.post('/login', async (req, res) => {
  try {
    const { username, password } = req.body;
    const admin = await Admin.findOne({ username: username.trim() });

    if (!admin || !(await bcrypt.compare(password, admin.password))) {
      req.session.flash = { type: 'danger', message: 'Galat username ya password!' };
      return res.redirect('/login');
    }

    req.session.admin = { id: admin._id, username: admin.username };
    req.session.flash = { type: 'success', message: `Welcome back, ${admin.username}!` };
    res.redirect('/courses');
  } catch (err) {
    req.session.flash = { type: 'danger', message: 'Login error: ' + err.message };
    res.redirect('/login');
  }
});

router.post('/logout', (req, res) => {
  delete req.session.admin;
  req.session.flash = { type: 'info', message: 'Aap successfully logout ho gaye hain.' };
  res.redirect('/courses');
});

module.exports = router;