
import { SignJWT, importPKCS8 } from "jose";

const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";

const FIRESTORE_SCOPE =
    "https://www.googleapis.com/auth/datastore";

const FIRESTORE_BASE =
    "https://firestore.googleapis.com/v1";

let cachedToken = null;
let tokenExpiry = 0;
let cachedPrivateKey = null;

// Get Google OAuth access token
async function getAccessToken(env) {
    if (cachedToken && Date.now() < tokenExpiry - 60000) {
        return cachedToken;
    }

    const account = JSON.parse(
        env.GOOGLE_APPLICATION_CREDENTIALS
    );

    if (
        !account.client_email ||
        !account.private_key ||
        account.project_id !== env.FIREBASE_PROJECT_ID
    ) {
        throw new Error("Invalid Firebase service account configuration");
    }

    if (!cachedPrivateKey) {
        cachedPrivateKey = await importPKCS8(
            account.private_key.replace(/\\n/g, "\n"),
            "RS256"
        );
    }

    const now = Math.floor(Date.now() / 1000);

    const assertion = await new SignJWT({
        scope: FIRESTORE_SCOPE
    })
        .setProtectedHeader({ alg: "RS256", typ: "JWT" })
        .setIssuer(account.client_email)
        .setAudience(GOOGLE_TOKEN_URL)
        .setIssuedAt(now)
        .setExpirationTime(now + 3600)
        .sign(cachedPrivateKey);

    const response = await fetch(GOOGLE_TOKEN_URL, {
        method: "POST",
        headers: {
            "Content-Type": "application/x-www-form-urlencoded"
        },
        body: new URLSearchParams({
            grant_type:
                "urn:ietf:params:oauth:grant-type:jwt-bearer",
            assertion
        })
    });

    if (!response.ok) {
        const errorDetails = await response.text();

        throw new Error(
            `Firebase OAuth failed (${response.status}): ${errorDetails}`
        );
    }

    const result = await response.json();

    cachedToken = result.access_token;
    tokenExpiry = Date.now() + result.expires_in * 1000;

    return cachedToken;
}

// Convert JavaScript values into Firestore REST values
function encodeValue(value) {
    if (value === null) {
        return { nullValue: "NULL_VALUE" };
    }

    if (typeof value === "string") {
        return { stringValue: value };
    }

    if (typeof value === "boolean") {
        return { booleanValue: value };
    }

    if (typeof value === "number") {
        if (!Number.isFinite(value)) {
            throw new Error("Invalid numeric value");
        }

        return Number.isInteger(value)
            ? { integerValue: String(value) }
            : { doubleValue: value };
    }

    if (value instanceof Date) {
        return { timestampValue: value.toISOString() };
    }

    if (Array.isArray(value)) {
        return {
            arrayValue: {
                values: value.map(encodeValue)
            }
        };
    }

    if (typeof value === "object") {
        return {
            mapValue: {
                fields: encodeFields(value)
            }
        };
    }

    throw new Error("Unsupported Firestore data type");
}

function encodeFields(data) {
    return Object.fromEntries(
        Object.entries(data).map(([key, value]) => [
            key,
            encodeValue(value)
        ])
    );
}

// Decode Firestore REST values into JavaScript values
function decodeValue(value) {
    if ("stringValue" in value) return value.stringValue;
    if ("integerValue" in value) return Number(value.integerValue);
    if ("doubleValue" in value) return value.doubleValue;
    if ("booleanValue" in value) return value.booleanValue;
    if ("nullValue" in value) return null;
    if ("timestampValue" in value) return value.timestampValue;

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
        Object.entries(fields).map(([key, value]) => [
            key,
            decodeValue(value)
        ])
    );
}

// Firestore REST request
async function firestoreRequest(env, path, options = {}) {
    const token = await getAccessToken(env);

    const url =
        `${FIRESTORE_BASE}/projects/` +
        `${env.FIREBASE_PROJECT_ID}/databases/(default)/documents/${path}`;

    const response = await fetch(url, {
        ...options,
        headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
            ...options.headers
        }
    });

    if (!response.ok) {
        const error = await response.text();

        throw new Error(
            `Firestore request failed (${response.status}): ${error}`
        );
    }

    if (response.status === 204) {
        return null;
    }

    return response.json();
}

// Create a document with an automatically generated ID
export async function createDocument(env, collection, data) {
    if (!/^[a-zA-Z0-9_-]+$/.test(collection)) {
        throw new Error("Invalid collection name");
    }

    const result = await firestoreRequest(env, collection, {
        method: "POST",
        body: JSON.stringify({
            fields: encodeFields(data)
        })
    });

    return {
        id: result.name.split("/").pop(),
        ...decodeFields(result.fields)
    };
}

// Read a document
export async function getDocument(env, collection, id) {
    const result = await firestoreRequest(
        env,
        `${collection}/${encodeURIComponent(id)}`
    );

    return {
        id: result.name.split("/").pop(),
        ...decodeFields(result.fields)
    };
}

// Delete a document
export async function deleteDocument(env, collection, id) {
    return firestoreRequest(
        env,
        `${collection}/${encodeURIComponent(id)}`,
        { method: "DELETE" }
    );
}

// Update selected document fields
export async function updateDocument(env, collection, id, data) {
    const fields = encodeFields(data);

    const query = Object.keys(fields)
        .map(key => `updateMask.fieldPaths=${encodeURIComponent(key)}`)
        .join("&");

    const result = await firestoreRequest(
        env,
        `${collection}/${encodeURIComponent(id)}?${query}`,
        {
            method: "PATCH",
            body: JSON.stringify({ fields })
        }
    );

    return {
        id: result.name.split("/").pop(),
        ...decodeFields(result.fields)
    };
}
