require("dotenv").config(); // must be first, so credentials load before Firebase starts

const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");
const { FieldValue } = require("firebase-admin/firestore");
const { getAuth } = require("firebase-admin/auth");
const db = require("./config/firebase"); // initializes the Admin SDK

const app = express();

// Uncomment only when deployed behind a proxy (Render, Railway, etc.)
// app.set("trust proxy", 1);

// Must match servicePlans in script.js exactly
const servicePlans = {
  "Website Development": ["Basic Website", "Business Website", "Custom Development"],
  "Web Applications": ["Business Website", "Custom Development"],
  "Android Applications": ["Custom Development"],
  "E-Commerce Solutions": ["Business Website", "Custom Development"],
};

// ---------- Security middleware ----------
const allowedOrigins = (process.env.ALLOWED_ORIGINS || "")
  .split(",")
  .map((o) => o.trim())
  .filter(Boolean);

app.use(helmet());
app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin || allowedOrigins.includes(origin)) return callback(null, true);
      callback(new Error("Not allowed by CORS"));
    },
    methods: ["GET", "POST", "PATCH"],
  })
);
app.use(express.json({ limit: "10kb" }));

// Contact form: max 5 submissions per IP per 15 minutes
const contactLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, error: "Too many requests. Please try again later." },
});

// Admin routes: max 60 requests per IP per 15 minutes
const adminLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, error: "Too many requests. Please try again later." },
});

// ---------- Admin auth middleware ----------
async function requireAdmin(req, res, next) {
  try {
    const header = req.headers.authorization || "";
    const token = header.startsWith("Bearer ") ? header.slice(7) : null;
    if (!token) return res.status(401).json({ success: false, error: "Unauthorized" });

    const decoded = await getAuth().verifyIdToken(token);
    if (decoded.admin !== true) {
      return res.status(403).json({ success: false, error: "Forbidden" });
    }
    req.user = decoded;
    next();
  } catch (err) {
    res.status(401).json({ success: false, error: "Unauthorized" });
  }
}

// ---------- Public routes ----------
app.get("/api/health", (req, res) => {
  res.json({ status: "ok" });
});

app.post("/api/contact", contactLimiter, async (req, res) => {
  try {
    const { name, email, phone, service, plan, subject, message, website } = req.body || {};

    // Honeypot: real users leave this hidden field empty, bots fill it
    if (website) return res.json({ success: true });

    // Whitelist and clean the fields
    const clean = {
      name: String(name || "").trim(),
      email: String(email || "").trim().toLowerCase(),
      phone: String(phone || "").trim(),
      service: String(service || "").trim(),
      plan: String(plan || "").trim(),
      subject: String(subject || "").trim(),
      message: String(message || "").trim(),
    };

    // Validate
    const errors = {};
    if (clean.name.length < 2 || clean.name.length > 100)
      errors.name = "Name must be 2-100 characters.";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean.email) || clean.email.length > 254)
      errors.email = "Enter a valid email address.";
    if (clean.phone && !/^[0-9+()\-\s]{7,20}$/.test(clean.phone))
      errors.phone = "Enter a valid phone number.";

    if (!Object.prototype.hasOwnProperty.call(servicePlans, clean.service))
      errors.service = "Select a valid service.";
    else if (!servicePlans[clean.service].includes(clean.plan))
      errors.plan = "Select a valid plan.";

    if (clean.subject.length > 150)
      errors.subject = "Subject must be 150 characters or fewer.";
    if (clean.message.length < 10 || clean.message.length > 2000)
      errors.message = "Message must be 10-2000 characters.";

    if (Object.keys(errors).length > 0) {
      return res.status(400).json({ success: false, errors });
    }

    // Save to Firestore
    const ref = await db.collection("contacts").add({
      ...clean,
      status: "new",
      createdAt: FieldValue.serverTimestamp(),
    });

    res.status(201).json({ success: true, id: ref.id });
  } catch (err) {
    console.error("Contact error:", err);
    res.status(500).json({ success: false, error: "Something went wrong. Please try again." });
  }
});

// ---------- Admin routes ----------
app.get("/api/admin/contacts", adminLimiter, requireAdmin, async (req, res) => {
  try {
    const snap = await db
      .collection("contacts")
      .orderBy("createdAt", "desc")
      .limit(100)
      .get();

    const contacts = snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        ...data,
        createdAt: data.createdAt ? data.createdAt.toDate().toISOString() : null,
      };
    });

    res.json({ success: true, contacts });
  } catch (err) {
    console.error("Admin list error:", err);
    res.status(500).json({ success: false, error: "Could not load contacts." });
  }
});

app.patch("/api/admin/contacts/:id", adminLimiter, requireAdmin, async (req, res) => {
  try {
    const status = String((req.body && req.body.status) || "");
    if (!["new", "read", "done"].includes(status)) {
      return res.status(400).json({ success: false, error: "Invalid status." });
    }
    await db.collection("contacts").doc(req.params.id).update({ status });
    res.json({ success: true });
  } catch (err) {
    console.error("Admin update error:", err);
    res.status(500).json({ success: false, error: "Could not update." });
  }
});

// ---------- Error handler (CORS rejections, bad JSON, etc.) ----------
app.use((err, req, res, next) => {
  console.error(err.message);
  res.status(400).json({ success: false, error: "Bad request." });
});

// ---------- Start ----------
const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`Server running on port ${PORT}`));