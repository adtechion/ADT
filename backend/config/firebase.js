require("dotenv").config();
const fs = require("fs");
const path = require("path");
const { initializeApp, applicationDefault, cert } = require("firebase-admin/app");
const { getFirestore } = require("firebase-admin/firestore");

function loadCredential() {
  // Production: full JSON in a secret
  if (process.env.GOOGLE_APPLICATION_CREDENTIALS_JSON) {
    const account = JSON.parse(process.env.GOOGLE_APPLICATION_CREDENTIALS_JSON);
    account.private_key = account.private_key?.replace(/\\n/g, "\n");
    return cert(account);
  }

  // Local: path to key file
  const p = process.env.GOOGLE_APPLICATION_CREDENTIALS;
  if (p) {
    const keyPath = path.resolve(p);
    if (!fs.existsSync(keyPath)) throw new Error(`Key file not found: ${keyPath}`);
    return cert(JSON.parse(fs.readFileSync(keyPath, "utf8")));
  }

  return applicationDefault();
}

initializeApp({
  credential: loadCredential(),
  projectId: process.env.FIREBASE_PROJECT_ID || "adtech-3945a",
});

module.exports = getFirestore();