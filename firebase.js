// frontend/firebase.js  (browser, used only by admin.html for login)
// Get these values from: Firebase Console -> Project settings -> General -> Your apps -> Web app
// These web config values are not secrets. NEVER put serviceAccountKey.json contents here.
import { initializeApp } from "https://www.gstatic.com/firebasejs/11.0.2/firebase-app.js";
import { getAuth } from "https://www.gstatic.com/firebasejs/11.0.2/firebase-auth.js";

const firebaseConfig = {
  apiKey: "AIzaSyCXVQHgQfPmdjkEfplbOJnAfrGsyRGQWUE",
  authDomain: "adtech-3945a.firebaseapp.com",
  projectId: "adtech-3945a",
  storageBucket: "adtech-3945a.firebasestorage.app",
  messagingSenderId: "722278058080",
  appId: "1:722278058080:web:1d4a2a4cb0c8ce02885b05",
  measurementId: "G-86DQNPLW51"
};

const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);