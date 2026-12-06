// backend/scripts/setAdmin.js
// Usage (from inside backend/):  node scripts/setAdmin.js <UID>
require("dotenv").config();
require("../config/firebase"); // initializes the Admin SDK
const { getAuth } = require("firebase-admin/auth");

const uid = process.argv[2];
if (!uid) {
  console.error("Usage: node scripts/setAdmin.js <UID>");
  process.exit(1);
}

getAuth()
  .setCustomUserClaims(uid, { admin: true })
  .then(() => {
    console.log("Admin claim set for", uid, "- log out and log in again to use it.");
    process.exit(0);
  })
  .catch((err) => {
    console.error(err.message);
    process.exit(1);
  });