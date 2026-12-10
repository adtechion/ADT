import { SignJWT, importPKCS8 } from "jose";

const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
const FIRESTORE_SCOPE = "https://www.googleapis.com/auth/datastore";
const FIRESTORE_BASE = "https://firestore.googleapis.com/v1";

let cachedToken = null;
let tokenExpiry = 0;
let cachedPrivateKey = null;
let cachedAccount = null;

// ---------------------------------------------------------------------------
// Credentials
// ---------------------------------------------------------------------------

// Reads the service-account JSON from the Worker secret.
// Preferred: GOOGLE_APPLICATION_CREDENTIALS_JSON
// Fallback:  GOOGLE_APPLICATION_CREDENTIALS, but only if it holds JSON (not a file path)
function loadAccount(env) {
    if (cachedAccount) return cachedAccount;

    const raw =
        env.GOOGLE_APPLICATION_CREDENTIALS_JSON ||
        (env.GOOGLE_APPLICATION_CREDENTIALS?.trim().startsWith("{")
            ? env.GOOGLE_APPLICATION_CREDENTIALS
            : null);

    if (!raw) {
        throw new Error(
            "Missing service account JSON. Set the GOOGLE_APPLICATION_CREDENTIALS_JSON secret " +
            "(a file path will not work inside a Worker)."
        );
    }

    let account;
    try {
        account = JSON.parse(raw);
    } catch {
        throw new Error("Service account secret is not valid JSON");
    }

    if (!account.client_email || !account.private_key) {
        throw new Error("Service account JSON is missing client_email or private_key");
    }

    if (env.FIREBASE_PROJECT_ID && account.project_id !== env.FIREBASE_PROJECT_ID) {
        throw new Error(
            `Project mismatch: key is for "${account.project_id}" but FIREBASE_PROJECT_ID is "${env.FIREBASE_PROJECT_ID}"`
        );
    }

    cachedAccount = account;
    return account;
}

function getProjectId(env) {
    return env.FIREBASE_PROJECT_ID || loadAccount(env).project_id;
}

// ---------------------------------------------------------------------------
// OAuth access token
// ---------------------------------------------------------------------------

async function getAccessToken(env) {
    if (cachedToken && Date.now() < tokenExpiry - 60000) {
        return cachedToken;
    }

    const account = loadAccount(env);

    if (!cachedPrivateKey) {
        cachedPrivateKey = await importPKCS8(
            account.private_key.replace(/\\n/g, "\n"),
            "RS256"
        );
    }

    const now = Math.floor(Date.now() / 1000);

    const assertion = await new SignJWT({ scope: FIRESTORE_SCOPE })
        .setProtectedHeader({ alg: "RS256", typ: "JWT" })
        .setIssuer(account.client_email)
        .setSubject(account.client_email)
        .setAudience(GOOGLE_TOKEN_URL)
        .setIssuedAt(now)
        .setExpirationTime(now + 3600)
        .sign(cachedPrivateKey);

    const response = await fetch(GOOGLE_TOKEN_URL, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
            grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
            assertion
        })
    });

    if (!response.ok) {
        const details = await response.text();
        throw new Error(`Firebase OAuth failed (${response.status}): ${details}`);
    }

    const result = await response.json();

    cachedToken = result.access_token;
    tokenExpiry = Date.now() + result.expires_in * 1000;

    return cachedToken;
}

// ---------------------------------------------------------------------------
// Value encoding / decoding (JS <-> Firestore REST format)
// ---------------------------------------------------------------------------

function encodeValue(value) {
    if (value === null) return { nullValue: "NULL_VALUE" };
    if (typeof value === "string") return { stringValue: value };
    if (typeof value === "boolean") return { booleanValue: value };

    if (typeof value === "number") {
        if (!Number.isFinite(value)) throw new Error("Invalid numeric value");
        return Number.isInteger(value)
            ? { integerValue: String(value) }
            : { doubleValue: value };
    }

    if (value instanceof Date) {
        if (Number.isNaN(value.getTime())) throw new Error("Invalid date value");
        return { timestampValue: value.toISOString() };
    }

    if (Array.isArray(value)) {
        return { arrayValue: { values: value.map(encodeValue) } };
    }

    if (typeof value === "object") {
        return { mapValue: { fields: encodeFields(value) } };
    }

    throw new Error(`Unsupported Firestore data type: ${typeof value}`);
}

function encodeFields(data) {
    return Object.fromEntries(
        Object.entries(data)
            .filter(([, v]) => v !== undefined) // skip undefined instead of throwing
            .map(([key, value]) => [key, encodeValue(value)])
    );
}

function decodeValue(value) {
    if ("stringValue" in value) return value.stringValue;
    if ("integerValue" in value) return Number(value.integerValue);
    if ("doubleValue" in value) return value.doubleValue;
    if ("booleanValue" in value) return value.booleanValue;
    if ("nullValue" in value) return null;
    if ("timestampValue" in value) return value.timestampValue;
    if ("referenceValue" in value) return value.referenceValue;
    if ("geoPointValue" in value) return value.geoPointValue;
    if ("bytesValue" in value) return value.bytesValue; // base64 string

    if ("arrayValue" in value) {
        return (value.arrayValue.values || []).map(decodeValue);
    }

    if ("mapValue" in value) {
        return decodeFields(value.mapValue.fields || {});
    }

    return undefined;
}

function decodeFields(fields = {}) {
    return Object.fromEntries(
        Object.entries(fields).map(([key, value]) => [key, decodeValue(value)])
    );
}

// ---------------------------------------------------------------------------
// Validation helpers
// ---------------------------------------------------------------------------

function assertCollection(collection) {
    if (typeof collection !== "string" || !/^[a-zA-Z0-9_-]+$/.test(collection)) {
        throw new Error("Invalid collection name");
    }
}

function assertId(id) {
    if (typeof id !== "string" || id.length === 0 || id.includes("/")) {
        throw new Error("Invalid document id");
    }
}

// Field names that aren't simple identifiers must be wrapped in backticks in updateMask
function maskPath(key) {
    return /^[a-zA-Z_][a-zA-Z_0-9]*$/.test(key)
        ? key
        : "`" + key.replace(/\\/g, "\\\\").replace(/`/g, "\\`") + "`";
}

// ---------------------------------------------------------------------------
// Firestore REST request
// ---------------------------------------------------------------------------

async function firestoreRequest(env, path, options = {}) {
    const token = await getAccessToken(env);

    const url =
        `${FIRESTORE_BASE}/projects/${getProjectId(env)}` +
        `/databases/(default)/documents/${path}`;

    const response = await fetch(url, {
        ...options,
        headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
            ...options.headers
        }
    });

    if (response.status === 404) {
        return { notFound: true };
    }

    if (!response.ok) {
        const error = await response.text();
        throw new Error(`Firestore request failed (${response.status}): ${error}`);
    }

    if (response.status === 204) return null;

    return response.json();
}

function toDoc(result) {
    return {
        id: result.name.split("/").pop(),
        ...decodeFields(result.fields)
    };
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

// Create a document with an auto-generated ID
export async function createDocument(env, collection, data) {
    assertCollection(collection);

    const result = await firestoreRequest(env, collection, {
        method: "POST",
        body: JSON.stringify({ fields: encodeFields(data) })
    });

    if (result?.notFound) throw new Error("Collection path not found");
    return toDoc(result);
}

// Read a document. Returns null if it does not exist.
export async function getDocument(env, collection, id) {
    assertCollection(collection);
    assertId(id);

    const result = await firestoreRequest(
        env,
        `${collection}/${encodeURIComponent(id)}`
    );

    if (result?.notFound) return null;
    return toDoc(result);
}

// Delete a document (Firestore returns success even if it did not exist)
export async function deleteDocument(env, collection, id) {
    assertCollection(collection);
    assertId(id);

    await firestoreRequest(env, `${collection}/${encodeURIComponent(id)}`, {
        method: "DELETE"
    });

    return { id, deleted: true };
}

// Update selected fields of an EXISTING document. Returns null if it does not exist.
export async function updateDocument(env, collection, id, data) {
    assertCollection(collection);
    assertId(id);

    const fields = encodeFields(data);
    const keys = Object.keys(fields);

    if (keys.length === 0) {
        throw new Error("No fields to update");
    }

    const query =
        keys.map(k => `updateMask.fieldPaths=${encodeURIComponent(maskPath(k))}`).join("&") +
        "&currentDocument.exists=true"; // prevents PATCH from silently creating the doc

    const result = await firestoreRequest(
        env,
        `${collection}/${encodeURIComponent(id)}?${query}`,
        {
            method: "PATCH",
            body: JSON.stringify({ fields })
        }
    );

    if (result?.notFound) return null;
    return toDoc(result);
}