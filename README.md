# CoursePro LMS — Full-Stack Learning Management System

A full-stack EdTech and coaching institute management platform built with **Node.js**, **Express.js**, **MongoDB**, and **EJS**. Designed for real-world institutes to manage courses, video classrooms, student admissions, discount coupons, PDF receipts, verifiable certificates, and revenue analytics.

---

## Key Features

### Student Portal & Learning Experience
- **Student Authentication:** Account registration with profile photo upload and bcrypt-hashed passwords.
- **Smart Checkout & Promo Codes:** Instant enrollment with UPI, Card, or Cash at Institute modes plus live promo code validation (default code: `WELCOME20`).
- **Interactive Video Classroom:** Embedded YouTube lectures, lesson-wise study notes, and live progress tracking.
- **Automated PDF Documents:** Instant downloadable **Admission & Fee Receipts** (`INV-XXXX`) and **Course Completion Certificates** (`CERT-XXXX`) unlocked automatically at 100% progress.
- **5-Star Reviews & Doubt Q&A:** Enrolled students can rate/review courses and post doubts directly under lectures.

### Admin Dashboard & Institute Controls
- **Course & Curriculum Builder:** Full CRUD for courses with thumbnail uploads, search, category/status filters, sorting, pagination, and Grid/Table views.
- **Revenue & Analytics Dashboard:** Live Chart.js graphs for course enrollments and category distribution, paid vs. pending fee tracking, and 1-click payment status toggles.
- **Student & Enrollment Management:** Dedicated **All Students** directory, enrollment records with photo previews, and 1-click **CSV Export** for Excel.
- **Promo Coupon Manager:** Create, toggle, and track usage of percentage or flat-amount discount coupons.
- **Public Certificate Verification:** Anyone can verify certificate authenticity at `/verify` using a unique Certificate ID.
- **Modern UI:** Responsive Bootstrap 5 + custom Glassmorphic design with persistent Light/Dark mode.

---

## Tech Stack

| Layer | Technologies |
| :--- | :--- |
| **Backend** | Node.js, Express.js, Mongoose, express-session, bcryptjs |
| **Database** | MongoDB |
| **Frontend** | EJS, Bootstrap 5, Bootstrap Icons, Custom CSS, Chart.js |
| **File & PDF Engine** | Multer (Image Uploads), PDFKit (Receipts & Certificates) |

---

## Project Structure

```text
coursepro-lms/
├── middleware/        # Auth guards (Admin/Student) & Multer upload configs
├── models/            # Mongoose schemas (Admin, Student, Course, Enrollment, Coupon, Review, Doubt)
├── public/            # Custom CSS styles & uploaded media
├── routes/            # Modular Express routes (Auth, Courses, Enrollments, LMS, Pro features)
├── views/             # EJS templates & reusable partials (navbar, footer)
└── server.js          # Application entry point & default data seeder
