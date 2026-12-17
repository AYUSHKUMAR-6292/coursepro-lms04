function isAdmin(req, res, next) {
  if (req.session && req.session.admin) {
    return next();
  }
  req.session.flash = {
    type: 'danger',
    message: 'Yeh action sirf Admin ke liye hai. Pehle Admin login karein.'
  };
  res.redirect('/login');
}

function isStudent(req, res, next) {
  if (req.session && req.session.student) {
    return next();
  }
  req.session.flash = {
    type: 'warning',
    message: 'Aage badhne ke liye pehle apna Student account login karein.'
  };
  res.redirect('/student/auth?tab=login');
}

module.exports = { isAdmin, isStudent };