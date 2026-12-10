const path = require("path");
const fs = require("fs");
const { initializeApp, applicationDefault, cert } = require("firebase-admin/app");
const { getFirestore } = require("firebase-admin/firestore");

function loadCredential() {
  // Production: secret environment variable
  if (process.env.GOOGLE_APPLICATION_CREDENTIALS) {
    const account = JSON.parse(process.env.GOOGLE_APPLICATION_CREDENTIALS);
    if (account.private_key) {
      account.private_key = account.private_key.replace(/\\n/g, "\n");
    }
    return cert(account);
  }

  // Local: key file, resolved relative to the backend folder (not the current directory)
  const credentialPath = process.env.GOOGLE_APPLICATION_CREDENTIALS;

  const keyPath = credentialPath
    ? path.resolve(credentialPath)
    : path.resolve(__dirname, "..", process.env.GOOGLE_APPLICATION_CREDENTIALS);

  if (fs.existsSync(keyPath)) {
    return cert(require(keyPath));
  }

  // Last resort: Google default credentials
  return applicationDefault();
}

initializeApp({
  credential: loadCredential(),
  projectId: "adtech-3945a",
});

const db = getFirestore();

module.exports = db;