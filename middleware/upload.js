const multer = require('multer');
const path = require('path');
const fs = require('fs');

const uploadDir = path.join(__dirname, '..', 'public', 'uploads');
fs.mkdirSync(uploadDir, { recursive: true });

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, uploadDir),
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    const prefix = file.fieldname === 'thumbnail' ? 'course' : 'student';
    cb(null, `${prefix}-${Date.now()}-${Math.round(Math.random() * 1e6)}${ext}`);
  }
});

const fileFilter = (req, file, cb) => {
  const allowed = /jpeg|jpg|png|webp|gif/;
  const validExt = allowed.test(path.extname(file.originalname).toLowerCase());
  const validMime = allowed.test(file.mimetype);
  if (validExt && validMime) return cb(null, true);
  cb(new Error('Sirf JPG, PNG, WEBP ya GIF image upload kar sakte hain.'));
};

const upload = multer({
  storage,
  fileFilter,
  limits: { fileSize: 2 * 1024 * 1024 }
});

function handleUpload(fieldName, getRedirectUrl) {
  return (req, res, next) => {
    upload.single(fieldName)(req, res, (err) => {
      if (err) {
        const msg =
          err.code === 'LIMIT_FILE_SIZE'
            ? 'Image size 2MB se kam honi chahiye.'
            : err.message;
        req.session.flash = { type: 'danger', message: msg };
        return res.redirect(getRedirectUrl(req));
      }
      next();
    });
  };
}

const uploadThumbnail = handleUpload('thumbnail', (req) =>
  req.originalUrl.includes('/edit/') ? req.originalUrl : '/courses/new'
);
const uploadStudentPhoto = handleUpload('studentPhoto', (req) => `/courses/view/${req.params.courseId}`);
const uploadStudentAvatar = handleUpload('photo', () => '/student/auth?tab=register');

module.exports = { uploadThumbnail, uploadStudentPhoto, uploadStudentAvatar };